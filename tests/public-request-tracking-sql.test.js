// Local-only database regression: NODE_PATH=<PGlite installation>/node_modules node tests/public-request-tracking-sql.test.js
const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
 const db=new PGlite();
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA ops_intake; CREATE SCHEMA ops_cutover;
 CREATE TABLE ops_intake.configuration(singleton boolean,owner_id uuid);
 INSERT INTO ops_intake.configuration VALUES(true,'00000000-0000-0000-0000-000000000001');
 CREATE TABLE public.ops_preview_workspaces(user_id uuid,state jsonb);
 CREATE TABLE public.ops_preview_links(user_id uuid,sample_id text,order_id uuid);
 CREATE TABLE public.accepted_fixture(order_number text,status text,order_total numeric);
 CREATE FUNCTION public.public_order_tracking_lookup(tracking_identifier text) RETURNS SETOF public.accepted_fixture LANGUAGE sql AS $$SELECT * FROM public.accepted_fixture WHERE order_number=upper(trim(tracking_identifier))$$;
 CREATE FUNCTION ops_cutover.is_rehearsal(actor uuid,kind text,id text) RETURNS boolean LANGUAGE sql AS $$SELECT id='rehearsal'$$;`);
 await db.exec(fs.readFileSync('supabase/migrations/20261130200017_public_request_tracking.sql','utf8'));
 const owner='00000000-0000-0000-0000-000000000001';
 const cases=[
 {id:'received',reference:'OP-0000207',quoteStage:'request',privateNotes:'SECRET',customer:'PRIVATE'},
 {id:'draft',reference:'OP-0000208',quoteStage:'draft'},
 {id:'sent',reference:'OP-0000209',quoteStage:'sent'},
 {id:'accepted',reference:'OP-0000210',quoteStage:'sent'},
 {id:'rehearsal',reference:'OP-0000211',quoteStage:'request'},
 {id:'snapshot',reference:'OP-0000212',snapshot:{total:20}},
 {id:'duplicate1',reference:'OP-0000213'}, {id:'duplicate2',reference:'OP-0000213'},
 {id:'linked',reference:'OP-0000214'},
 ];
 await db.query('INSERT INTO public.ops_preview_workspaces VALUES($1,$2)',[owner,JSON.stringify({orders:cases})]);
 await db.query('INSERT INTO public.ops_preview_workspaces VALUES($1,$2)',['00000000-0000-0000-0000-000000000002',JSON.stringify({orders:[{id:'foreign',reference:'OP-0000215'}]})]);
 await db.query('INSERT INTO public.ops_preview_links VALUES($1,$2,$3)',[owner,'linked','00000000-0000-0000-0000-000000000003']);
 await db.exec("INSERT INTO public.accepted_fixture VALUES('OP-0000210','printing',42)");
 const lookup=async number=>(await db.query('SELECT * FROM public.public_project_tracking_lookup($1)',[number])).rows.map(r=>r.public_project_tracking_lookup);
 assert.deepEqual(await lookup('op-207'),[{order_number:'OP-0000207',order_title:'Your project request',status:'request_received'}]);
 assert.equal((await lookup('OP-208'))[0].status,'quote_in_preparation');
 assert.equal((await lookup('OP-209'))[0].status,'quote_awaiting_approval');
 assert.deepEqual(await lookup('OP-0000210'),[{order_number:'OP-0000210',status:'printing',order_total:42}]);
 for(const number of ['OP-211','OP-212','OP-213','OP-214','OP-215','OP-999','bad','%',''])assert.deepEqual(await lookup(number),[],number);
 await db.exec('SET ROLE anon');
 assert.equal((await lookup('OP-207'))[0].status,'request_received');
 await assert.rejects(db.query('SELECT * FROM public.ops_preview_workspaces'));
 await db.close();
 console.log('PASS: SQL migration compiles; 15 lookup cases, anonymous access, privacy, duplicate/foreign/rehearsal/snapshot/linked exclusions and accepted precedence.');
})().catch(e=>{console.error(e);process.exitCode=1;});
