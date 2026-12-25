// 完整备份的重活：打包加核对、恢复预览。由 full-backup.mjs 放到单独线程里跑，主线程继续响应请求。
import { createHash } from "node:crypto";
import { parentPort, workerData } from "node:worker_threads";
import { inspectBackup, packDirectory, previewRestore } from "./full-backup.mjs";

const { task, directory, at, bytes } = workerData;
try {
  if (task === "preview") parentPort.postMessage({ result: await previewRestore(directory, bytes) });
  else {
    const packed = await packDirectory(directory, { clock: () => at });
    inspectBackup(packed.bytes);
    const sha256 = createHash("sha256").update(packed.bytes).digest("hex");
    parentPort.postMessage({ result: { ...packed, sha256 } }, [packed.bytes.buffer]);
  }
} catch (error) {
  parentPort.postMessage({ error: { message: error.message, status: error.status || 500 } });
}
