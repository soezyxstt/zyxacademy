import { buildNativeOfflineSnapshot } from "./native-snapshot";
import { registerSyncNativeSnapshotBuilder } from "./reading-store";

registerSyncNativeSnapshotBuilder(buildNativeOfflineSnapshot);

export * from "./reading-store";
export { buildNativeOfflineSnapshot };
