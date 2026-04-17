# S3 Files WordPress Demo

This CDK app demonstrates how to run a stateful application such as WordPress on ECS Fargate while storing the shared application files on the new Amazon S3 Files feature.

The demo provisions a VPC, MariaDB, an S3 bucket backed by S3 Files, a private ECR repository seeded with the Bitnami WordPress image, and an internet-facing load-balanced Fargate service.

## What It Deploys

- `VPC`: public, private-with-egress, and isolated subnets with `natGateways: 0`
- `Database`: a MariaDB instance in isolated subnets with credentials stored in Secrets Manager
- `S3Files`: an S3 bucket, S3 Files file system, access point, and mount targets
- `ECR`: a private ECR repository populated from `public.ecr.aws/bitnami/wordpress:latest`
- `App`: an `ApplicationLoadBalancedFargateService` running WordPress and mounting S3 Files at `/bitnami/wordpress`

`bin/app.ts` wires these stacks together and makes `App` depend on the infrastructure stacks.

## Why S3 Files Here

WordPress is stateful because it writes uploaded media, plugins, themes, and other runtime data to the filesystem. In this demo, those files live on S3 Files instead of ephemeral container storage, so multiple Fargate tasks can share the same persistent content.

## Useful Commands

- `npm run build` - compile the TypeScript CDK app
- `npm run watch` - recompile on change
- `npx cdk list` - list available stacks: `VPC`, `Database`, `S3Files`, `ECR`, `App`
- `npx cdk synth <StackId>` - synthesize a specific stack template
- `npx cdk deploy <StackId>` - deploy a specific stack
- `npx cdk diff <StackId>` - compare a stack against the deployed state

## Notes

- This is a demo stack and as such several resources use destructive cleanup settings such as `RemovalPolicy.DESTROY`, `autoDeleteObjects`, and `emptyOnDelete`.
- `AppStack` currently hardcodes demo WordPress defaults such as admin credentials and site metadata.
