import { z } from "zod";

const grants = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .regex(/^[^\0]+$/),
  )
  .default([])
  .readonly();
const timeout = z.int().min(1000).max(120000).default(15000);
const bytes = z.int().positive().max(2147483647);
export const sandboxConfigSchema = z
  .strictObject({
    // Legacy workspace marker, never a switch to bypass enforcement.
    enabled: z.literal(true).optional(),
    file: z
      .strictObject({ allowed_paths: grants })
      .prefault({})
      .transform((v) => ({ allowedPaths: v.allowed_paths }))
      .readonly(),
    shell: z
      .strictObject({
        allowed_commands: grants,
        timeout_ms: timeout,
        max_output_bytes: bytes.default(65536),
      })
      .prefault({})
      .transform((v) => ({
        allowedCommands: v.allowed_commands,
        timeoutMs: v.timeout_ms,
        maxOutputBytes: v.max_output_bytes,
      }))
      .readonly(),
    http: z
      .strictObject({
        allowed_domains: grants,
        timeout_ms: timeout,
        max_response_bytes: bytes.default(262144),
        allow_private_network: z.boolean().default(false),
      })
      .prefault({})
      .transform((v) => ({
        allowedDomains: v.allowed_domains,
        timeoutMs: v.timeout_ms,
        maxResponseBytes: v.max_response_bytes,
        allowPrivateNetwork: v.allow_private_network,
      }))
      .readonly(),
  })
  .prefault({})
  .readonly();
export type SandboxConfig = z.infer<typeof sandboxConfigSchema>;
