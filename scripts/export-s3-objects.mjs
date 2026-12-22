import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { S3Client, ListObjectsV2Command, GetObjectCommand } from "@aws-sdk/client-s3";

const bucket = process.env.S3_BUCKET?.trim();
const endpoint = process.env.S3_INTERNAL_ENDPOINT?.trim();
const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) throw new Error("Configuração S3 incompleta");

const root = await mkdtemp(join(tmpdir(), "chatinova-objects-"));
const client = new S3Client({ endpoint, region: process.env.S3_REGION?.trim() || "us-east-1", forcePathStyle: true, credentials: { accessKeyId, secretAccessKey } });
try {
  let token;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }));
    for (const item of page.Contents ?? []) {
      if (!item.Key) continue;
      const safeKey = item.Key.replace(/^\/+/, "").split("/").filter(part => part && part !== "." && part !== "..").join("/");
      if (!safeKey) continue;
      const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: item.Key }));
      const bytes = object.Body ? await object.Body.transformToByteArray() : new Uint8Array();
      const target = join(root, safeKey);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);

  await new Promise((resolve, reject) => {
    const tar = spawn("tar", ["-czf", "-", "-C", root, "."], { stdio: ["ignore", "inherit", "inherit"] });
    tar.once("error", reject);
    tar.once("exit", code => code === 0 ? resolve() : reject(new Error(`tar terminou com código ${code}`)));
  });
} finally {
  client.destroy();
  await rm(root, { recursive: true, force: true });
}
