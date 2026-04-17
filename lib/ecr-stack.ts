import type { StackProps } from 'aws-cdk-lib';
import type { Construct } from 'constructs';

import { RemovalPolicy, Stack } from 'aws-cdk-lib';
import { IRepository, Repository } from 'aws-cdk-lib/aws-ecr';
import { DockerImageName, ECRDeployment } from 'cdk-ecr-deployment';

interface EcrStackProps extends StackProps {
  readonly ecrRepoName: string;
};

export class EcrStack extends Stack {
  public readonly ecrRepo: IRepository;

  constructor(scope: Construct, id: string, props: EcrStackProps) {
    super(scope, id, props);

    const { ecrRepoName } = props;

    this.ecrRepo = this.createEcrRepo(ecrRepoName);
    this.deployWordPressImage(this.ecrRepo);
  }

  /**
   * Creates an ECR repository for the application.
   */
  private createEcrRepo(ecrRepoName: EcrStackProps['ecrRepoName']) {
    const ecrRepo = new Repository(this, 'AppRepo', {
      repositoryName: ecrRepoName,
      emptyOnDelete: true,
      removalPolicy: RemovalPolicy.DESTROY, // Delete repo on stack delete
    });

    return ecrRepo;
  }

  /**
   * Mirrors the public Bitnami WordPress image into the private application ECR
   * repository so private ECS tasks can pull it through VPC endpoints.
   */
  private deployWordPressImage(ecrRepo: IRepository) {
    new ECRDeployment(this, 'DeployWordPressImage', {
      src: new DockerImageName('public.ecr.aws/bitnami/wordpress:latest'),
      dest: new DockerImageName(`${ecrRepo.repositoryUri}:latest`),
    });
  }
}
