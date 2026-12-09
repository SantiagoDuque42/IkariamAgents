// Compatibility transport for the existing Python CLI. Never evaluates input as code.
import { readFileSync } from "node:fs";
import { arbitrate } from "./arbitration.mjs";
import { checkPlan, allianceIssue } from "./feasibility.mjs";
import { orderEffect, preflightDecision, storageConstructionIssue, verifyReceipt } from "./executor.mjs";
import { validateDocument } from "./contracts.mjs";
import * as upgraders from "./upgraders.mjs";
const methods = { arbitrate, checkPlan, allianceIssue, orderEffect, preflightDecision, storageConstructionIssue, verifyReceipt, validateDocument, ...upgraders };
try {
  const { method, args } = JSON.parse(readFileSync(0, "utf8"));
  if (!Object.hasOwn(methods, method) || !Array.isArray(args))
    throw new Error("unknown_kernel_method");
  process.stdout.write(JSON.stringify({ result: methods[method](...args) }));
}
catch (error) {
  process.stdout.write(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
}
