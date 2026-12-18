import { Duration, RemovalPolicy } from 'aws-cdk-lib';
import { HttpApi } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface ApiProps {
  /** Compiled Lambda entry point of the backend (backend/dist/lambda.js). */
  readonly entry: string;
  /** Lock file used to resolve the backend dependencies while bundling. */
  readonly depsLockFilePath: string;
}

/**
 * The NestJS API running on Lambda behind an API Gateway HTTP API.
 * The function is bundled from the compiled backend (`nest build` output), because
 * Nest's dependency injection needs the decorator metadata that `tsc` emits.
 */
export class Api extends Construct {
  readonly httpApi: HttpApi;
  readonly handler: NodejsFunction;

  constructor(scope: Construct, id: string, props: ApiProps) {
    super(scope, id);

    const logGroup = new LogGroup(this, 'Logs', {
      retention: RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    this.handler = new NodejsFunction(this, 'Handler', {
      entry: props.entry,
      depsLockFilePath: props.depsLockFilePath,
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      // More memory also means more CPU, which shortens the Nest cold start.
      memorySize: 1024,
      timeout: Duration.seconds(15),
      logGroup,
      environment: { NODE_ENV: 'production' },
      bundling: {
        format: OutputFormat.ESM,
        target: 'node24',
        minify: true,
        // Keeps class names readable in logs and in Nest error messages.
        keepNames: true,
        sourceMap: true,
        // Some dependencies are CommonJS and call require(); ESM output needs it defined.
        banner: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
        // Optional Nest packages this app does not use; Nest only loads them on demand.
        externalModules: [
          '@nestjs/microservices',
          '@nestjs/microservices/*',
          '@nestjs/websockets',
          '@nestjs/websockets/*',
          'class-transformer',
          'class-transformer/*',
          'class-validator',
        ],
      },
    });

    this.httpApi = new HttpApi(this, 'HttpApi', {
      description: 'Card checkout store API',
      defaultIntegration: new HttpLambdaIntegration('LambdaIntegration', this.handler),
      createDefaultStage: false,
    });

    this.httpApi.addStage('DefaultStage', {
      stageName: '$default',
      autoDeploy: true,
      // Basic protection against abuse; the API also has its own rate limiting later.
      throttle: { rateLimit: 20, burstLimit: 40 },
    });
  }
}
