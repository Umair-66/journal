// Dependencies for the operational scripts in /scripts (seed-beta, wipe-beta,
// preflight). They live at the repository root, outside any package, so they
// reach the api's dependencies through here.
export { default as pg } from 'pg';
export { DeleteObjectsCommand, S3Client } from '@aws-sdk/client-s3';
