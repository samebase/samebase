// @samebase/alchemy-convex: the Convex plane for Alchemy v2.
export { bindComponent, type ComponentBinding } from "./Component.ts";
export {
  ACCESS_TOKEN_ENV,
  Credentials,
  CredentialsError,
  DEPLOY_KEY_ENV,
  fromConfig,
  fromValues,
} from "./Credentials.ts";
export {
  AbsoluteRootDir,
  AmbiguousDeployment,
  Deployment,
  type DeploymentAttributes,
  DeploymentIdentityChange,
  type DeploymentInput,
  type DeploymentProps,
  ProductionDeploymentNotFound,
} from "./Deployment.ts";
export {
  LocalDeployment,
  type LocalDeploymentAttributes,
  LocalDeploymentNotFound,
  type LocalDeploymentProps,
} from "./LocalDeployment.ts";
export { ConvexApiError, ManagementApi } from "./ManagementApi.ts";
export {
  AmbiguousProject,
  CreatedProjectNotFound,
  type DeploymentRegion,
  Project,
  ProjectDeploymentChange,
  type ProjectAttributes,
  ProjectNotFound,
  type ProjectProps,
  ProjectTeamChange,
} from "./Project.ts";
export { Providers, providers } from "./Providers.ts";
export {
  DEPLOYMENT_RUN_KEY,
  type DeploymentRun,
  deploymentRunOf,
} from "@samebase/alchemy-kit/deployment-run";
export {
  RUN_RECORD_KEY,
  type RunRecord,
  RunRecordError,
  runRecord,
  withRunRecord,
} from "@samebase/alchemy-kit/run-record";
export { state, STORE_PROJECT_NAME } from "./State.ts";
export {
  CodePushFailed,
  ConvexAppNotFound,
  ConvexCliNotFound,
  EnvironmentNeedsDeployKey,
  type EnvValue,
  parseDeployOutput,
  PushTargetMismatch,
  type Source,
  VariablesOwnedBySomeoneElse,
} from "./Push.ts";
