import { Stack, StackProps } from 'aws-cdk-lib';
import { CfnSecurityGroupIngress, IVpc } from 'aws-cdk-lib/aws-ec2';
import { IRepository } from 'aws-cdk-lib/aws-ecr';
import { CfnTaskDefinition, Cluster, ContainerImage, ICluster, Secret } from 'aws-cdk-lib/aws-ecs';
import { ApplicationLoadBalancedFargateService } from 'aws-cdk-lib/aws-ecs-patterns';
import { ManagedPolicy, PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { IDatabaseInstance } from 'aws-cdk-lib/aws-rds';
import { IBucket } from 'aws-cdk-lib/aws-s3';
import { CfnAccessPoint, CfnFileSystem } from 'aws-cdk-lib/aws-s3files';
import { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

interface AppStackProps extends StackProps {
  readonly vpc: IVpc;
  readonly ecrRepo: IRepository;
  readonly dbInstance: IDatabaseInstance;
  readonly dbSecret: ISecret;
  readonly s3FilesBucket: IBucket;
  readonly s3FilesFileSystem: CfnFileSystem;
  readonly s3FilesAccessPoint: CfnAccessPoint;
};

export class AppStack extends Stack {
  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);

    const { vpc, ecrRepo, dbInstance, dbSecret, s3FilesBucket, s3FilesFileSystem, s3FilesAccessPoint } = props;

    const cluster = this.createCluster(vpc);

    const fargateService = this.createFargateService(ecrRepo, dbSecret, cluster);

    this.configureS3Files(fargateService, s3FilesBucket, s3FilesFileSystem, s3FilesAccessPoint);

    this.configureSecurityGroupToDb(dbInstance, fargateService);
  }

  /**
   * Creates an ECS cluster in the specified VPC.
   * This cluster will host the Fargate service.
   */
  private createCluster(vpc: IVpc) {
    const cluster = new Cluster(this, 'AppCluster', {
      clusterName: 'WordpressDemoCluster',
      vpc,
    });

    return cluster;
  }

  /**
   * Creates an ECS Fargate service with an Application Load Balancer.
   * The service runs a WordPress container from the ECR repository.
   */
  private createFargateService(ecrRepo: IRepository, dbSecret: ISecret, cluster: ICluster) {
    const fargateService = new ApplicationLoadBalancedFargateService(this, 'AppService', {
      serviceName: 'WordpressDemoService',
      cluster,
      cpu: 256,
      memoryLimitMiB: 512,
      desiredCount: 2,
      publicLoadBalancer: true,
      taskImageOptions: {
        containerName: 'WordpressDemoContainer',
        family: 'WordpressDemoTask',
        image: ContainerImage.fromEcrRepository(ecrRepo, 'latest'),
        containerPort: 8080,
        secrets: {
          WORDPRESS_DATABASE_USER: Secret.fromSecretsManager(dbSecret, 'username'),
          WORDPRESS_DATABASE_PASSWORD: Secret.fromSecretsManager(dbSecret, 'password'),
          WORDPRESS_DATABASE_HOST: Secret.fromSecretsManager(dbSecret, 'host'),
        },
        environment: {
          WORDPRESS_DATABASE_NAME: 'bitnami_wordpress',
          WORDPRESS_DATABASE_PORT_NUMBER: '3306',
          WORDPRESS_ENABLE_DATABASE_SSL: 'yes',
          WORDPRESS_VERIFY_DATABASE_SSL: 'no',
          MYSQL_CLIENT_ENABLE_SSL: 'yes',
          WORDPRESS_USERNAME: 'admin',
          WORDPRESS_PASSWORD: 'change-me-admin-password',
          WORDPRESS_EMAIL: 'admin@example.com',
          WORDPRESS_BLOG_NAME: 'WordPress Demo',
        },
      },
      minHealthyPercent: 100,
    });

    //* If the base path has some processing, set up a specific health check endpoint instead such as '/health' to ping.
    fargateService.targetGroup.configureHealthCheck({
      path: '/',
    });

    return fargateService;
  }

  /**
   * Grants the task access to the backing S3 bucket and patches the underlying
   * ECS task definition with the S3 Files volume configuration and mount point.
   */
  private configureS3Files(
    fargateService: ApplicationLoadBalancedFargateService,
    s3FilesBucket: IBucket,
    s3FilesFileSystem: CfnFileSystem,
    s3FilesAccessPoint: CfnAccessPoint,
  ) {
    const bucketArn = s3FilesBucket.bucketArn;

    fargateService.taskDefinition.taskRole.addManagedPolicy(
      ManagedPolicy.fromAwsManagedPolicyName('AmazonS3FilesClientReadWriteAccess'),
    );

    fargateService.taskDefinition.taskRole.addToPrincipalPolicy(new PolicyStatement({
      sid: 'S3ObjectReadAccess',
      actions: ['s3:GetObject', 's3:GetObjectVersion'],
      resources: [`${bucketArn}/*`],
    }));

    fargateService.taskDefinition.taskRole.addToPrincipalPolicy(new PolicyStatement({
      sid: 'S3BucketListAccess',
      actions: ['s3:ListBucket'],
      resources: [bucketArn],
    }));

    const volumeName = 's3files';
    const mountPath = '/bitnami/wordpress';

    fargateService.taskDefinition.defaultContainer?.addMountPoints({
      containerPath: mountPath,
      sourceVolume: volumeName,
      readOnly: false,
    });

    const cfnTaskDefinition = fargateService.taskDefinition.node.defaultChild as CfnTaskDefinition;
    const existingVolumes = Array.isArray(cfnTaskDefinition.volumes) ? cfnTaskDefinition.volumes : [];

    cfnTaskDefinition.volumes = [
      ...existingVolumes,
      {
        name: volumeName,
        s3FilesVolumeConfiguration: {
          accessPointArn: s3FilesAccessPoint.attrAccessPointArn,
          fileSystemArn: s3FilesFileSystem.attrFileSystemArn,
          rootDirectory: '/',
        },
      },
    ];
  }

  /**
   * Configures the security group to allow traffic from the Fargate service to the database.
   * This is necessary for the application to connect to the database.
   */
  private configureSecurityGroupToDb(dbInstance: IDatabaseInstance, fargateService: ApplicationLoadBalancedFargateService) {
    new CfnSecurityGroupIngress(this, 'AppToDb', {
      groupId: dbInstance.connections.securityGroups[0].securityGroupId,
      sourceSecurityGroupId: fargateService.service.connections.securityGroups[0].securityGroupId,
      ipProtocol: 'tcp',
      fromPort: dbInstance.instanceEndpoint.port,
      toPort: dbInstance.instanceEndpoint.port,
    });
  }
}
