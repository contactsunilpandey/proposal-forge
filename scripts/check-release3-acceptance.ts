import {readFileSync} from 'node:fs';
import {checkRelease3Acceptance} from '../src/lib/proposal/release3-acceptance';
const path=process.argv[2];
if(!path) { console.error('Provide the independently reviewed benchmark JSON path. No model calls are made.'); process.exitCode=1; }
else {
  try {
    const result=checkRelease3Acceptance(JSON.parse(readFileSync(path,'utf8')));
    console.log(JSON.stringify(result,null,2));
    process.exitCode=result.accepted?0:1;
  } catch { console.error('The benchmark evidence could not be read or parsed.'); process.exitCode=1; }
}
