// Isolated PostgreSQL schema. No application records are changed.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
require('dotenv').config({path:path.join(__dirname,'../.env')});
const {Pool}=require('pg');
const bcrypt=require('bcryptjs');
const jwt=require('jsonwebtoken');
const schema='cleanlink_test_'+Date.now();
const adminPool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_SSL==='true'?{rejectUnauthorized:false}:undefined});
let server,db,base,checks=0;
async function check(label,fn){await fn();checks++;console.log('PASS '+label);}
async function call(method,url,body,session,options={}){
  const headers={'Content-Type':'application/json',Origin:base,...(session?{Cookie:session.cookie,'X-CSRF-Token':session.csrf}:{}),...options};
  const r=await fetch(base+'/api'+url,{method,headers,body:body?JSON.stringify(body):undefined});
  const data=await r.json();return {status:r.status,data,cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
async function login(email){const r=await call('POST','/auth/login',{email,password:'Testing2026!'});assert.equal(r.status,200);return {cookie:r.cookie,csrf:r.data.csrf,user:r.data.user};}
async function main(){
  await adminPool.query(`CREATE SCHEMA "${schema}"`);
  process.env.PGOPTIONS=`-c search_path=${schema}`;
  process.env.PORT='4045';
  db=require('../src/db');
  assert.equal((await db.query('SELECT current_schema() AS s')).rows[0].s,schema,'Isolated schema must be selected');
  await db.query(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  await db.query(fs.readFileSync(path.join(__dirname,'../db/upgrade-v2.sql'),'utf8'));
  const hash=await bcrypt.hash('Testing2026!',10);
  const users={};for(const [name,role] of [['admin','admin'],['master','master'],['other','master'],['client','user']]){
    users[name]=(await db.query(`INSERT INTO users(name,email,password_hash,role,phone,verification_status) VALUES($1,$2,$3,$4,'+7 700 000 00 00',$5) RETURNING id`,[name,name+'@test.local',hash,role,role==='master'?'verified':'not_required'])).rows[0].id;
  }
  await db.query("INSERT INTO categories(slug,name) VALUES('apartment','Уборка квартиры')");
  const serviceId=(await db.query(`INSERT INTO services(master_id,category_id,title,price,extra_rate,duration_minutes,duration,included)
    VALUES($1,1,'Тестовая уборка',5000,100,120,'2 часа','["Полы"]') RETURNING id`,[users.master])).rows[0].id;
  const app=require('../src/app');server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});base=`http://127.0.0.1:${server.address().port}`;
  const admin=await login('admin@test.local'),master=await login('master@test.local'),other=await login('other@test.local'),client=await login('client@test.local');
  await check('Sessions, saved profiles and staff lists never return contact fields',async()=>{
    for(const session of [admin,client,master]){
      const me=(await call('GET','/auth/me',null,session)).data.user;
      for(const person of [session.user,me]) {
        assert(!('email' in person || 'phone' in person));
        assert.equal(person.hasPhone,true);
      }
    }
    const people=(await call('GET','/admin/users',null,admin)).data;
    assert(people.length && people.every(p=>!('email' in p || 'phone' in p || 'sharedPhone' in p)));
    const result=await call('PATCH','/auth/me',{name:'client',phone:''},client);
    assert.equal(result.status,200);
    assert(!('phone' in result.data.user || 'email' in result.data.user));
    const {rows:[row]}=await db.query('SELECT phone FROM users WHERE id=$1',[users.client]);
    assert.equal(row.phone,'+7 700 000 00 00');
    const {privateResponse}=require('../src/privacy');
    const included=privateResponse('included',['Тел. 8 (707) 100-20-30, office@example.org','Цена 12 000 ₸']);
    assert.deepEqual(included,['Тел. [номер скрыт], [почта скрыта]','Цена 12 000 ₸']);
  });
  await check('PostgreSQL health',async()=>assert.equal((await call('GET','/health')).data.db,'up'));
  await check('Public service excludes account secrets',async()=>{const r=await call('GET','/services/'+serviceId);assert.equal(r.status,200);assert(!/password|email|token_version|clientPhone/i.test(JSON.stringify(r.data)));});
  const expiredToken=jwt.sign({sub:users.client,ver:0},require('../src/config').jwtSecret,{expiresIn:-1});
  for(const [label,token] of [['expired',expiredToken],['invalid','not-a-jwt']]){
    const stale={cookie:'cleanlink_session='+token,csrf:''};
    await check('Public service accepts '+label+' session as guest',async()=>{const r=await call('GET','/services/'+serviceId,null,stale);assert.equal(r.status,200);assert.equal(r.data.canReview,false);});
    await check('Protected profile rejects '+label+' session',async()=>assert.equal((await call('GET','/auth/me',null,stale)).status,401));
  }
  await check('Category and city filters',async()=>assert.equal((await call('GET','/services?category=office')).data.length,0));
  await check('SQL injection is treated as search text',async()=>assert.equal((await call('GET',"/services?search="+encodeURIComponent("' OR 1=1 --"))).data.length,0));
  await check('Unknown service returns 404',async()=>assert.equal((await call('GET','/services/999999')).status,404));
  await check('Unauthenticated booking rejected',async()=>assert.equal((await call('POST','/bookings',{})).status,401));
  await check('Client cannot access admin users',async()=>assert.equal((await call('GET','/admin/users',null,client)).status,403));
  await check('Cookie mutations require CSRF token',async()=>assert.equal((await call('PATCH','/auth/me',{},client,{'X-CSRF-Token':''})).status,403));
  await check('Cross-origin mutation rejected',async()=>assert.equal((await call('POST','/auth/login',{},null,{Origin:'https://untrusted.example'})).status,403));
  await check('Cannot register admin role',async()=>{const r=await call('POST','/auth/register',{name:'New User',email:'new@test.local',phone:'8 (707) 100-20-30',password:'Testing2026!',role:'admin'});assert.equal(r.status,201);assert.equal(r.data.user.role,'user');});
  await check('Weak password rejected',async()=>assert.equal((await call('POST','/auth/register',{name:'New User',email:'weak@test.local',password:'123'})).status,400));
  await check('Duplicate email rejected',async()=>assert.equal((await call('POST','/auth/register',{name:'New User',email:'new@test.local',phone:'7071002030',password:'Testing2026!'})).status,409));
  await check('Registration normalizes local numbers and rejects invalid codes', async()=>{
    const r=await db.query("SELECT phone FROM users WHERE email='new@test.local'");
    assert.equal(r.rows[0].phone,'+77071002030');
    for(const phone of ['+7 000 999 99 99','7++12345678','', '+77012345'])
      assert.equal((await call('POST','/auth/register',{name:'New User',email:'bad-phone@test.local',password:'Testing2026!',phone})).status,400);
    assert.equal((await call('PATCH','/auth/me',{name:'Client',phone:'+7 000 999 99 99'},client)).status,400);
    const {contactPhone}=require('../src/phone');
    assert.equal(contactPhone('‪+7 707 100 2030‬'),'+77071002030');
    const masked=contactPhone('7071002030',{is_demo:true});
    assert.equal(masked,'+7 707 ••• 20 30');
    assert.equal(contactPhone(masked,{is_demo:true,phone:masked}),masked);
    assert.throws(()=>contactPhone(masked));
  });
  await check('Empty daily commissions report is restricted to administrators',async()=>{
    assert.equal((await call('GET','/admin/commissions',null,client)).status,403);
    assert.equal((await call('GET','/admin/commissions',null,master)).status,403);
    const report=await call('GET','/admin/commissions',null,admin);
    assert.equal(report.status,200);
    assert.deepEqual(report.data.orders,[]);
    assert.equal(report.data.percent,10);
    assert.equal((await call('GET','/admin/analytics',null,client)).status,403);
    const empty=(await call('GET','/admin/analytics',null,admin)).data;
    assert.equal(empty.clients.orders,0);
    assert.equal(empty.simulated.orders,0);
    assert.equal((await call('GET','/admin/commissions?day=2026-02-30',null,admin)).status,400);
  });
  const day=new Date(Date.now()+5*3600000+3*86400000).toISOString().slice(0,10);
  const availability=(await call('GET',`/services/${serviceId}/availability?day=${day}&area=60&extras=oven`)).data;
  await check('Server computes area and extras price',async()=>{assert.equal(availability.quote.total,9000);assert.equal(availability.quote.duration,180);assert(availability.slots.length>0);});
  await check('Invalid dates rejected',async()=>assert.equal((await call('GET',`/services/${serviceId}/availability?day=2026-02-30&area=40`)).status,400));
  await check('Unknown extra rejected',async()=>assert.equal((await call('GET',`/services/${serviceId}/availability?day=${day}&area=40&extras=evil`)).status,400));
  const payload={serviceId,scheduledAt:availability.slots[0].startsAt,area:60,extras:['oven'],expectedTotal:9000,address:'Тестовая улица, дом 10',phone:'+7 700 000 00 00',comment:'Тест'};
  await check('Price tampering rejected',async()=>assert.equal((await call('POST','/bookings',{...payload,expectedTotal:1},client)).status,409));
  await check('Orders reject invalid phones',async()=>assert.equal((await call('POST','/bookings',{...payload,phone:'+7 000 000 00 00'},client)).status,400));
  const concurrent=await Promise.all([call('POST','/bookings',payload,client),call('POST','/bookings',payload,client)]);
  await check('Concurrent booking: one succeeds, one conflicts',async()=>assert.deepEqual(concurrent.map(x=>x.status).sort(),[201,409]));
  const bid=concurrent.find(x=>x.status===201).data.id;
  await check('Daily commissions use creation in Almaty and include cancelled training orders',async()=>{
    const inserted=await db.query(`INSERT INTO bookings (service_id,user_id,master_id,address,price,status,scheduled_at,is_demo,created_at)
      SELECT $1,$2,$3,'Test address',12345,'cancelled',now()-interval '7 days',true,
        ((now() AT TIME ZONE 'Asia/Almaty')::date + offset_days)::timestamp AT TIME ZONE 'Asia/Almaty'
      FROM unnest(ARRAY[-1,0,1]) AS t(offset_days) RETURNING id`,[serviceId,users.client,users.master]);
    try {
      const {data}=await call('GET','/admin/commissions',null,admin);
      assert.equal(data.orders.length,2);
      assert.equal(data.orders.find(o=>o.id===bid).estimateMinor,90000);
      const demo=data.orders.find(o=>o.demo);
      assert.equal(demo.status,'cancelled');
      assert.equal(demo.time,'00:00');
      assert.match(demo.appointment,/^\d\d\.\d\d\.\d{4} \d\d:\d\d$/);
      const picked=await call('GET','/admin/commissions?day='+data.day,null,admin);
      assert.deepEqual(picked.data,data);
      const metrics=(await call('GET','/admin/analytics',null,admin)).data;
      assert.equal(metrics.clients.orders,1);
      assert.equal(metrics.clients.active,1);
      assert.equal(metrics.clients.estimateMinor,90000);
      assert.equal(metrics.simulated.orders,2);
      assert.equal(metrics.simulated.cancelled,2);
      assert.equal(metrics.simulated.customers,1);
      assert.equal(metrics.simulated.estimateMinor,0);
      assert.equal(metrics.clients.volume,0);
      assert.equal(demo.estimateMinor,123450);
      assert.equal(metrics.clients.waivedMinor,0);
      await assert.rejects(db.query('UPDATE bookings SET demo_commission_waived=true WHERE id=$1',[bid]),{code:'23514'});
      await db.query('UPDATE bookings SET demo_commission_waived=true WHERE id=ANY($1)',[inserted.rows.map(o=>o.id)]);
      const excluded=(await call('GET','/admin/analytics',null,admin)).data.simulated;
      assert.equal(excluded.waivedCount,0);
      assert.equal(excluded.waivedMinor,0);
      await db.query("UPDATE bookings SET status='completed' WHERE id=$1",[demo.id]);
      const report=(await call('GET','/admin/analytics',null,admin)).data.simulated;
      assert.equal(report.waivedCount,1);
      assert.equal(report.waivedMinor,123450);
      await db.query("UPDATE bookings SET payment_status='paid' WHERE id=$1",[demo.id]);
      const stats=(await call('GET','/admin/stats',null,admin)).data;
      assert.equal(stats.revenue,0);
      assert.equal(stats.paid,0);
      assert.equal(stats.bookings.pending,1);
      assert.equal(stats.simulated.bookings.completed,1);
      assert.equal(stats.simulated.bookings.cancelled,2);
      assert.equal(stats.simulated.revenue,12345);
      assert.equal(stats.simulated.paid,1);
      assert.equal(stats.simulated.estimateMinor,123450);
      assert.equal(stats.simulated.waivedMinor,123450);
      const daily=(await call('GET','/admin/commissions',null,admin)).data.orders;
      assert.equal(daily.find(o=>o.id===demo.id).waived,true);
      assert.equal(daily.find(o=>o.id===bid).waived,false);
      const fees=async()=> (await call('GET','/bookings/incoming',null,admin)).data;
      assert.equal((await fees()).find(o=>o.id===demo.id).reportFeeMinor,0);
      await db.query('UPDATE bookings SET demo_commission_waived=false WHERE id=$1',[demo.id]);
      assert.equal((await fees()).find(o=>o.id===demo.id).reportFeeMinor,123450);
    } finally { await db.query('DELETE FROM bookings WHERE id=ANY($1)',[inserted.rows.map(o=>o.id)]); }
  });
  await check('Overlapping interval rejected',async()=>assert.equal((await call('POST','/bookings',{...payload,scheduledAt:availability.slots[1].startsAt},client)).status,409));
  await check('Other master cannot change booking',async()=>assert.equal((await call('PATCH',`/bookings/${bid}/status`,{status:'confirmed'},other)).status,403));
  await check('Assigned master confirms booking',async()=>assert.equal((await call('PATCH',`/bookings/${bid}/status`,{status:'confirmed'},master)).status,200));
  await check('Confirmed order phone is private for every role',async()=>{
    for(const who of [admin,client,master]) {
      const data=(await call('GET',who===client?'/bookings/my':'/bookings/incoming',null,who)).data;
      const item=data.find(x=>x.id===bid);
      assert(item && !('clientPhone' in item || 'phone' in item || 'email' in item));
      assert.equal(item.address,payload.address);
    }
  });
  await check('Admin cannot delete a client or cleaner with an active order', async () => {
    for (const uid of [users.client, users.master]) {
      assert.equal((await call('DELETE', `/admin/users/${uid}`, null, admin)).status, 409);
    }
  });
  await check('Cannot complete a future booking',async()=>assert.equal((await call('PATCH',`/bookings/${bid}/status`,{status:'completed'},master)).status,400));
  await check('Cannot review unfinished booking',async()=>assert.equal((await call('POST',`/services/${serviceId}/reviews`,{rating:5,text:'Good'},client)).status,403));
  await check('Booking price remains fixed after service edit',async()=>{await db.query('UPDATE services SET price=7000 WHERE id=$1',[serviceId]);const r=await call('GET','/bookings/my',null,client);assert.equal(r.data[0].price,9000);});
  await db.query("UPDATE bookings SET scheduled_at=now()-interval '1 day' WHERE id=$1",[bid]);
  await check('Late client cancellation rejected',async()=>assert.equal((await call('PATCH',`/bookings/${bid}/status`,{status:'cancelled'},client)).status,400));
  await check('Complete past confirmed booking',async()=>assert.equal((await call('PATCH',`/bookings/${bid}/status`,{status:'completed'},master)).status,200));
  await check('Completed booking cannot return to confirmed',async()=>assert.equal((await call('PATCH',`/bookings/${bid}/status`,{status:'confirmed'},master)).status,400));
  await check('Review after completed booking succeeds',async()=>assert.equal((await call('POST',`/services/${serviceId}/reviews`,{rating:5,text:'Хорошая уборка'},client)).status,201));
  await check('Only staff administrators and test accounts see the private review examples',async()=>{
    assert.equal((await call('GET','/reviews/preview')).status,401);
    for (const session of [master,client]) assert.equal((await call('GET','/reviews/preview',null,session)).status,403);
    const {data}=await call('GET','/reviews/preview',null,admin);
    assert.equal(data.catalog.length,0);
    assert.equal(data.examples.length,4);
    assert.equal((await call('GET','/reviews/latest')).data.length,1);
  });
  await check('Ratings use saved reviews',async()=>assert.equal((await call('GET','/services/'+serviceId)).data.rating,5));
  await check('Master marks payment received',async()=>assert.equal((await call('PATCH',`/bookings/${bid}/payment`,{},master)).status,200));
  await check('Admin total counts paid completed bookings',async()=>assert.equal((await call('GET','/admin/stats',null,admin)).data.revenue,9000));
  await check('Notifications reach client',async()=>assert((await call('GET','/notifications',null,client)).data.length>=2));
  await check('Profile update persists',async()=>{const r=await call('PATCH','/auth/me',{name:'Обновлённый клиент',phone:'+7 701 000 00 00'},client);assert.equal(r.data.user.name,'Обновлённый клиент');});
  await check('Hide service without losing history',async()=>{assert.equal((await call('PATCH',`/services/${serviceId}/active`,{active:false},master)).status,200);assert.equal((await call('GET','/services/'+serviceId)).status,404);assert.equal((await call('GET','/bookings/my',null,client)).data.length,1);});
  await check('Logout revokes old session',async()=>{assert.equal((await call('POST','/auth/logout',{},client)).status,200);assert.equal((await call('GET','/auth/me',null,client)).status,401);});
  await check('Only admins can remove listings and accounts in the admin panel', async () => {
    assert.equal((await call('DELETE', `/admin/users/${users.master}`, null, master)).status, 403);
    assert.equal((await call('DELETE', `/admin/users/${users.master}`, null, admin, {'X-CSRF-Token':''})).status, 403);
    assert.equal((await call('DELETE', `/admin/users/${users.admin}`, null, admin)).status, 403);
    assert.equal((await call('DELETE', `/services/${serviceId}`, null, other)).status, 403);
    assert.equal((await call('DELETE', `/services/${serviceId}`, null, master)).status, 200);
    assert.equal((await call('PATCH', `/services/${serviceId}/active`, {active:true}, master)).status, 200);
  });
  await check('Admin can remove a service and keep its order and review', async () => {
    assert.equal((await call('DELETE', `/services/${serviceId}`, null, admin)).status, 200);
    for (const suffix of ['', '/availability']) {
      assert.equal((await call('GET', `/services/${serviceId}${suffix}`)).status, 404);
    }
    for (const session of [admin, master]) {
      assert.equal((await call('GET', '/services/mine', null, session)).data.length, 0);
      assert.equal((await call('PATCH', `/services/${serviceId}/active`, {active:true}, session)).status, 404);
    }
    assert.equal((await call('GET', '/bookings/incoming', null, admin)).data[0].serviceId, serviceId);
    assert.equal((await db.query('SELECT 1 FROM reviews WHERE service_id=$1', [serviceId])).rowCount, 1);
  });
  await check('Real funds and pending top-ups prevent deletion; demo balance does not', async () => {
    await db.query(fs.readFileSync(path.join(__dirname,'../db/upgrade-wallet.sql'),'utf8'));
    await db.query('INSERT INTO cleaner_wallets(master_id,is_demo,balance_minor) VALUES($1,false,10000),($1,true,50000)', [users.other]);
    await db.query(`INSERT INTO wallet_topups(id,master_id,amount_minor) VALUES(gen_random_uuid(),$1,10000)`, [users.other]);
    const url = `/admin/users/${users.other}`;
    assert.equal((await call('DELETE', url, null, admin)).status, 409);
    await db.query('UPDATE cleaner_wallets SET balance_minor=0 WHERE master_id=$1 AND NOT is_demo', [users.other]);
    assert.equal((await call('DELETE', url, null, admin)).status, 409);
    await db.query("UPDATE wallet_topups SET status='failed' WHERE master_id=$1", [users.other]);
    assert.equal((await call('DELETE', url, null, admin)).status, 200);
    assert.equal((await db.query('SELECT 1 FROM cleaner_wallets WHERE master_id=$1 AND is_demo', [users.other])).rowCount, 1);
  });
  await check('Admin can delete clients and cleaners with completed orders', async () => {
    const activeClient = await login('client@test.local');
    const service = await call('POST', '/services',
      {masterId:users.master, title:'Ещё одна уборка', category:'apartment', price:5000}, admin);
    assert.equal(service.status, 201);
    assert.equal((await call('GET', `/services/${service.data.id}`)).status, 200);
    for (const [uid, session] of [[users.client, activeClient], [users.master, master]]) {
      assert.equal((await call('DELETE', `/admin/users/${uid}`, null, admin)).status, 200);
      assert.equal((await call('GET', '/auth/me', null, session)).status, 401);
      assert.equal((await call('DELETE', `/admin/users/${uid}`, null, admin)).status, 404);
    }
    assert.equal((await call('POST', '/auth/login', {email:'client@test.local', password:'Testing2026!'})).status, 401);
    assert.equal((await call('GET', `/services/${service.data.id}`)).status, 404);
    assert.equal((await call('GET', '/services/mine', null, admin)).data.length, 0);
    const people = (await call('GET', '/admin/users', null, admin)).data;
    assert(!people.some(user => [users.client, users.master].includes(user.id)));
    const [completed] = (await call('GET', '/bookings/incoming', null, admin)).data;
    assert.equal(completed.id, bid);
    assert.equal(completed.status, 'completed');
    assert(!('clientPhone' in completed));
    assert.equal(completed.masterName, 'Удалённый клинер');
  });
  console.log(`\n${checks} checks passed. Application data unchanged.`);
}
main().catch(e=>{console.error('FAIL',e.message);process.exitCode=1;}).finally(async()=>{
  if(server)await new Promise(resolve=>server.close(resolve));
  if(db)await db.pool.end();
  if(!/^cleanlink_test_\d+$/.test(schema))throw new Error('Unsafe test schema');
  await adminPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await adminPool.end();
});
