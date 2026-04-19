import type { StackProps } from 'aws-cdk-lib';
import type { IVpc } from 'aws-cdk-lib/aws-ec2';
import type { IBucket } from 'aws-cdk-lib/aws-s3';
import type { CfnAccessPoint, CfnFileSystem, CfnMountTarget } from 'aws-cdk-lib/aws-s3files';
import type { Construct } from 'constructs';

import { RemovalPolicy, Stack } from 'aws-cdk-lib';
import { Peer, Port, SecurityGroup, SubnetType } from 'aws-cdk-lib/aws-ec2';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { BlockPublicAccess, Bucket } from 'aws-cdk-lib/aws-s3';
import { CfnAccessPoint as CfnS3AccessPoint, CfnFileSystem as CfnS3FileSystem, CfnMountTarget as CfnS3MountTarget } from 'aws-cdk-lib/aws-s3files';

interface S3FilesStackProps extends StackProps {
  readonly vpc: IVpc;
}

export class S3FilesStack extends Stack {
  public readonly s3FilesBucket: IBucket;
  public readonly s3FilesFileSystem: CfnFileSystem;
  public readonly s3FilesAccessPoint: CfnAccessPoint;
  public readonly s3FilesMountTargets: CfnMountTarget[];

  constructor(scope: Construct, id: string, props: S3FilesStackProps) {
    super(scope, id, props);

    const { vpc } = props;

    this.s3FilesBucket = this.createS3FilesBucket();

    const s3FilesBucketRole = this.createS3FilesBucketRole();

    this.s3FilesFileSystem = this.createS3FilesFileSystem(s3FilesBucketRole);

    this.s3FilesAccessPoint = this.createS3FilesAccessPoint();

    this.s3FilesMountTargets = this.createMountTargets(vpc);
  }

  /**
   * Creates the S3 bucket that backs the S3 Files file system.
   */
  private createS3FilesBucket() {
    return new Bucket(this, 'AppFilesBucket', {
      versioned: true,
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      removalPolicy: RemovalPolicy.DESTROY, // Keep `RETAIN` in prod.
      autoDeleteObjects: true, // Keep `false` in prod.
    });
  }

  /**
   * Creates the S3 Files file system backed by the app files bucket.
   */
  private createS3FilesFileSystem(s3FilesBucketRole: Role) {
    return new CfnS3FileSystem(this, 'S3FileSystem', {
      bucket: this.s3FilesBucket.bucketArn,
      roleArn: s3FilesBucketRole.roleArn,
      acceptBucketWarning: true,
    });
  }

  /**
   * Creates the access point used by workloads to mount the WordPress content directory.
   */
  private createS3FilesAccessPoint() {
    return new CfnS3AccessPoint(this, 'S3FilesAccessPoint', {
      fileSystemId: this.s3FilesFileSystem.attrFileSystemId,
      posixUser: { gid: '1001', uid: '1001' },
      rootDirectory: {
        path: '/wordpress',
        creationPermissions: { ownerGid: '1001', ownerUid: '1001', permissions: '755' },
      },
    });
  }

  /**
   * Creates the role assumed by S3 Files to synchronize data between the file
   * system and the backing S3 bucket.
   */
  private createS3FilesBucketRole() {
    const s3FilesBucketRole = new Role(this, 'S3FilesBucketRole', {
      assumedBy: new ServicePrincipal('elasticfilesystem.amazonaws.com', {
        conditions: {
          StringEquals: {
            'aws:SourceAccount': this.account,
          },
          ArnLike: {
            'aws:SourceArn': `arn:${this.partition}:s3files:${this.region}:${this.account}:file-system/*`,
          },
        },
      }),
    });

    s3FilesBucketRole.addToPolicy(new PolicyStatement({
      sid: 'S3BucketPermissions',
      actions: ['s3:ListBucket', 's3:ListBucketVersions'],
      resources: [this.s3FilesBucket.bucketArn],
      conditions: {
        StringEquals: {
          'aws:ResourceAccount': this.account,
        },
      },
    }));

    s3FilesBucketRole.addToPolicy(new PolicyStatement({
      sid: 'S3ObjectPermissions',
      actions: [
        's3:AbortMultipartUpload',
        's3:DeleteObject*',
        's3:GetObject*',
        's3:List*',
        's3:PutObject*',
      ],
      resources: [`${this.s3FilesBucket.bucketArn}/*`],
      conditions: {
        StringEquals: {
          'aws:ResourceAccount': this.account,
        },
      },
    }));

    s3FilesBucketRole.addToPolicy(new PolicyStatement({
      sid: 'EventBridgeManage',
      actions: [
        'events:DeleteRule',
        'events:DisableRule',
        'events:EnableRule',
        'events:PutRule',
        'events:PutTargets',
        'events:RemoveTargets',
      ],
      resources: [`arn:${this.partition}:events:*:*:rule/DO-NOT-DELETE-S3-Files*`],
      conditions: {
        StringEquals: {
          'events:ManagedBy': 'elasticfilesystem.amazonaws.com',
        },
      },
    }));

    s3FilesBucketRole.addToPolicy(new PolicyStatement({
      sid: 'EventBridgeRead',
      actions: [
        'events:DescribeRule',
        'events:ListRuleNamesByTarget',
        'events:ListRules',
        'events:ListTargetsByRule',
      ],
      resources: [`arn:${this.partition}:events:*:*:rule/*`],
    }));

    return s3FilesBucketRole;
  }


  /**
   * Creates the security group used by the S3 Files mount targets and allows
   * NFS traffic from private workloads inside the VPC.
   */
  private createMountTargets(vpc: IVpc) {
    const mountTargetSecurityGroup = new SecurityGroup(this, 'S3FilesMountTargetSg', {
      description: 'S3 Files mount target SG',
      vpc,
    });

    mountTargetSecurityGroup.addIngressRule(Peer.ipv4(vpc.vpcCidrBlock), Port.tcp(2049), 'Allow NFS from VPC');

    const mountTargetSubnets = vpc.selectSubnets({ subnetType: SubnetType.PRIVATE_WITH_EGRESS, onePerAz: true }).subnets;

    return mountTargetSubnets.map((subnet, index) => {
      return new CfnS3MountTarget(this, `S3FilesMountTarget${index + 1}`, {
        fileSystemId: this.s3FilesFileSystem.attrFileSystemId,
        subnetId: subnet.subnetId,
        securityGroups: [mountTargetSecurityGroup.securityGroupId],
      });
    });
  }
}
