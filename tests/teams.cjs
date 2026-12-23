// Run from the repository root with @electric-sql/pglite 0.6.4 installed.
const { PGlite } = require("@electric-sql/pglite"),
  fs = require("fs"),
  assert = require("node:assert/strict");
(async () => {
  const db = new PGlite();
  await db.exec(
    `create role anon; create role authenticated;create schema auth;create table auth.users(id uuid primary key default gen_random_uuid());create table auth.identities(user_id uuid,provider text, identity_data jsonb);create function auth.uid() returns uuid language sql as $$select current_setting('my.uid')::uuid$$; grant usage on schema auth to authenticated;`,
  );
  for (const f of fs.readdirSync("supabase/migrations").sort())
    await db.exec(fs.readFileSync("supabase/migrations/" + f, "utf8"));
  const users = (
    await db.query(
      "insert into auth.users select gen_random_uuid() from generate_series(1,6) returning id",
    )
  ).rows.map((u) => u.id);
  const role = async (i) =>
    db.exec("reset role;set my.uid='" + users[i] + "';set role authenticated");
  await role(0);
  const pid = (
    await db.query(
      "insert into public.projects(name) values ('Temporary') returning id",
    )
  ).rows[0].id;
  const rpc = async (op, args = {}) =>
    (
      await db.query("select public.workspace_action($1,$2,$3) as a", [
        pid,
        op,
        JSON.stringify(args),
      ])
    ).rows[0].a;
  const hash = (k) =>
    require("crypto").createHash("sha256").update(k).digest("hex");
  const read = "glr_" + "a".repeat(64),
    write = "gl_" + "b".repeat(64);
  await rpc("key", { label: "test", digest: hash(read) });
  await rpc("link", { repo: "test/app", hour: 5, day: 4, cadence: "daily" });
  await db.query("update projects set upload_hash=$1", [hash(write)]);
  for (const [i, tier] of ["owner", "viewer", "member", "admin"].entries()) {
    if (!i) continue;
    await role(0);
    await rpc("invite", { digest: hash(tier), role: tier });
    await role(i);
    assert.equal(await rpc("join", { token: tier }), pid);
    assert.equal((await rpc("info")).role, tier);
    await assert.rejects(db.query("select upload_hash from projects"));
    assert.equal((await db.query("select id from projects")).rows.length, 1);
    await assert.rejects(rpc("key", { label: "oops", digest: hash(tier) }));
    await role(4);
    await assert.rejects(rpc("join", { token: tier }));
  }
  const data = '[1,1700000000000,"000000000000",[[0,"0"]]]';
  const insert = () =>
    db.query("insert into evaluations(project_id,snapshot) values($1,$2)", [
      pid,
      data,
    ]);
  await role(1);
  await assert.rejects(insert());
  await assert.rejects(rpc("activity"));
  await assert.rejects(rpc("publish", { title: "Hidden" }));
  await role(2);
  await insert();
  await role(1);
  assert.equal((await db.query("select id from evaluations")).rows.length, 1);
  assert.equal(
    (await db.query("delete from evaluations returning id")).rows.length,
    0,
  );
  assert.equal(
    (await db.query("delete from projects returning id")).rows.length,
    0,
  );
  await role(4);
  assert.equal((await db.query("select id from evaluations")).rows.length, 0);
  await assert.rejects(rpc("info"));
  await role(3);
  await assert.rejects(rpc("role", { id: users[2], role: "admin" }));
  await rpc("role", { id: users[2], role: "viewer" });
  await rpc("remove", { id: users[1] });
  await role(1);
  await assert.rejects(rpc("info"));
  await db.exec("reset role; set role anon");
  await db.query("select submit_run($1,$2)", [
    write,
    data.replace('000000000000"', '000000000001"'),
  ]);
  const get = async (k) =>
    (await db.query("select history_v1($1) as h", [k])).rows[0].h;
  await assert.rejects(get(write));
  assert.equal((await get(read)).length, 2);
  for (let j = 1; j < 30; j++) await get(read);
  await assert.rejects(get(read), (e) => e.code === "PT429");
  await role(0);
  await rpc("publish", { title: "Public demo" });
  await db.query(
    "insert into evaluations(project_id,snapshot,source) values($1,$2,'Sample'),($1,$3,'Import')",
    [
      pid,
      data.replace("000000000000", "000000000002"),
      data.replace("000000000000", "000000000003").replace('"0"', '"034"'),
    ],
  );
  const page = (await rpc("info")).publication.handle;
  const view = async () =>
    (await db.query("select public.trust_page($1) as page", [page])).rows[0]
      .page;
  await db.exec("reset role;set role anon");
  const published = await view();
  assert.equal(published.runs.length, 3);
  assert.equal(published.runs[0].score, 57);
  assert.equal(published.runs[0].blocked, true);
  assert(!JSON.stringify(published).includes(pid));
  await assert.rejects(db.query("select * from private.activity"));
  await role(3);
  await assert.rejects(rpc("unpublish"));
  await role(0);
  await rpc("unpublish");
  assert.equal(await view(), null);
  await db.query("delete from evaluations");
  const events = await rpc("activity");
  for (const name of [
    "Removed run",
    "Changed role",
    "Published trust page",
    "Issued upload key",
  ])
    assert(events.some((e) => e.event === name));
  assert(!JSON.stringify(events).includes(hash(read)));
  const info = await rpc("info");
  assert.equal(info.keys[0].calls, 30);
  assert.equal(info.usage.read, 30);
  assert(!JSON.stringify(info).includes(hash(read)));
  await rpc("revoke", { id: info.keys[0].id });
  await db.exec("reset role;set role anon");
  await assert.rejects(get(read), (e) => e.code === "PT401");
  console.log(
    "Team, grants, invites, roles, keys, API limits and revocation passed",
  );
  await db.close();
})().catch((e) => {
  console.error(e.message, e.where);
  process.exit(1);
});
