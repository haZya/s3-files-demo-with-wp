#!/usr/bin/env node
import { App } from 'aws-cdk-lib';
import { AppStack } from '../lib/app-stack';
import { DatabaseStack } from '../lib/database-stack';
import { EcrStack } from '../lib/ecr-stack';
import { S3FilesStack } from '../lib/s3-files-stack';
import { VpcStack } from '../lib/vpc-stack';

const app = new App();

const vpcStack = new VpcStack(app, 'VPC');

const databaseStack = new DatabaseStack(app, 'Database', { vpc: vpcStack.vpc })
databaseStack.addDependency(vpcStack);

const s3FilesStack = new S3FilesStack(app, 'S3Files', {
  vpc: vpcStack.vpc,
});

const ecrStack = new EcrStack(app, 'ECR', {
  ecrRepoName: 'wordpress-demo-repo',
});

const appStack = new AppStack(app, 'App', {
  vpc: vpcStack.vpc,
  dbInstance: databaseStack.dbInstance,
  dbSecret: databaseStack.dbSecret,
  ecrRepo: ecrStack.ecrRepo,
  s3FilesBucket: s3FilesStack.s3FilesBucket,
  s3FilesFileSystem: s3FilesStack.s3FilesFileSystem,
  s3FilesAccessPoint: s3FilesStack.s3FilesAccessPoint,
});
appStack.addDependency(vpcStack);
appStack.addDependency(databaseStack);
appStack.addDependency(s3FilesStack);
appStack.addDependency(ecrStack);
