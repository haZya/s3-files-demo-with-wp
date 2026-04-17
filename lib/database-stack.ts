import type { StackProps } from 'aws-cdk-lib';
import type { IVpc } from 'aws-cdk-lib/aws-ec2';
import type { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import type { Construct } from 'constructs';

import { RemovalPolicy, Stack } from 'aws-cdk-lib';
import { InstanceClass, InstanceSize, InstanceType, SubnetType } from 'aws-cdk-lib/aws-ec2';
import { DatabaseInstance, DatabaseInstanceEngine, IDatabaseInstance, MariaDbEngineVersion, StorageType } from 'aws-cdk-lib/aws-rds';

interface DatabaseStackProps extends StackProps {
    readonly vpc: IVpc;
};

export class DatabaseStack extends Stack {
    public readonly dbInstance: IDatabaseInstance;
    public readonly dbSecret: ISecret;

    constructor(scope: Construct, id: string, props: DatabaseStackProps) {
        super(scope, id, props);

        const { vpc } = props;

        this.dbInstance = this.createDatabase(vpc);

        this.dbSecret = (this.dbInstance as DatabaseInstance).secret!;
    }

    /**
     * Creates the MariaDB instance in isolated subnets and lets RDS manage the
     * generated admin credentials in Secrets Manager.
     */
    private createDatabase(vpc: IVpc) {
        const instance = new DatabaseInstance(this, 'MariaDBInstance', {
            engine: DatabaseInstanceEngine.mariaDb({
                version: MariaDbEngineVersion.VER_11_8_6,
            }),
            vpc,
            vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
            instanceType: InstanceType.of(InstanceClass.T4G, InstanceSize.MICRO), // Free-tier eligible. Specify according to your needs.
            databaseName: 'bitnami_wordpress',
            allocatedStorage: 20, // Up to 20 GB is included in free tier.
            maxAllocatedStorage: 100,
            storageType: StorageType.GP2, // Free-tier eligible.
            storageEncrypted: true,
            removalPolicy: RemovalPolicy.DESTROY, // Keep `SNAPSHOT` in prod.
        });

        return instance;
    }
}
