declare namespace Cloudflare {
  interface Env {
    IKARIAM_ACCESS_ISSUER?: string;
    IKARIAM_ACCESS_AUDIENCE?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
