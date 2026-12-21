import { createLogger, validateReleaseTag } from "@oryxjs/core";

const release = validateReleaseTag(process.env.ORYX_RELEASE);

export const webLogger = createLogger({
  name: "oryxjs-web",
  ...(release ? { release } : {}),
});
