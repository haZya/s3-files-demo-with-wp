import type { StackProps } from 'aws-cdk-lib';
import type { IVpc } from 'aws-cdk-lib/aws-ec2';
import type { Construct } from 'constructs';

import { Stack } from 'aws-cdk-lib';
import { GatewayVpcEndpointAwsService, InterfaceVpcEndpointAwsService, SubnetType, Vpc } from 'aws-cdk-lib/aws-ec2';

export class VpcStack extends Stack {
    public readonly vpc: IVpc;

    constructor(scope: Construct, id: string, props?: StackProps) {
        super(scope, id, props);

        this.vpc = this.createVpc();
        this.addServiceEndpoints(this.vpc);
    }

    /**
     * Creates a VPC with public, private, and isolated subnets.
     * Public subnets are for load balancers and NAT gateways.
     * Private subnets are for application services.
     * Isolated subnets are for databases or other resources that do not require internet access.
     */
    private createVpc() {
        const vpc = new Vpc(this, 'Vpc', {
            maxAzs: 2,
            subnetConfiguration: [
                {
                    name: 'Public',
                    subnetType: SubnetType.PUBLIC,
                    cidrMask: 24,
                    mapPublicIpOnLaunch: false,
                },
                {
                    name: 'Private',
                    subnetType: SubnetType.PRIVATE_WITH_EGRESS,
                    cidrMask: 24,
                },
                {
                    name: 'Isolated',
                    subnetType: SubnetType.PRIVATE_ISOLATED,
                    cidrMask: 28,
                },
            ],
            natGateways: 0, // Avoid unless necessary. For service to service communication within AWS, use VPC endpoints instead.
        });

        return vpc;
    }

    /**
     * Adds the VPC endpoints needed for private ECS tasks to pull images,
     * fetch secrets, write logs, and access S3 without a NAT gateway.
     */
    private addServiceEndpoints(vpc: IVpc) {
        vpc.addGatewayEndpoint('S3GatewayEndpoint', {
            service: GatewayVpcEndpointAwsService.S3,
            subnets: [{ subnetType: SubnetType.PRIVATE_WITH_EGRESS }],
        });

        vpc.addInterfaceEndpoint('EcrDockerEndpoint', {
            service: InterfaceVpcEndpointAwsService.ECR_DOCKER,
            subnets: { subnetType: SubnetType.PRIVATE_WITH_EGRESS },
        });

        vpc.addInterfaceEndpoint('EcrApiEndpoint', {
            service: InterfaceVpcEndpointAwsService.ECR,
            subnets: { subnetType: SubnetType.PRIVATE_WITH_EGRESS },
        });

        vpc.addInterfaceEndpoint('CloudWatchLogsEndpoint', {
            service: InterfaceVpcEndpointAwsService.CLOUDWATCH_LOGS,
            subnets: { subnetType: SubnetType.PRIVATE_WITH_EGRESS },
        });

        vpc.addInterfaceEndpoint('SecretsManagerEndpoint', {
            service: InterfaceVpcEndpointAwsService.SECRETS_MANAGER,
            subnets: { subnetType: SubnetType.PRIVATE_WITH_EGRESS },
        });
    }
}
