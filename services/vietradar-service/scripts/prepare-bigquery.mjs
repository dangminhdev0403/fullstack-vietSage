import { prepareBigQuery } from '../src/bigquery-pipeline.mjs';
try {
  console.log(JSON.stringify(await prepareBigQuery(process.env,process.argv.includes('--dry-run'))));
} catch(error) {
  console.error('RADAR_PREPARE_FAILED',error.message?.startsWith('BigQuery')||/budget|GERS|coverage|configuration|source|Candidate|Places|existing/.test(error.message)?error.message:error.name);
  process.exitCode=1;
}
