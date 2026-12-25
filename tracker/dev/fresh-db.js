// Drops and recreates the test database named in DATABASE_URL. Refuses any name that does not end in _test.
import pg from 'pg';

const url = new URL(process.env.DATABASE_URL), name = url.pathname.slice(1);
if (!/^[a-z]+_test$/.test(name)) { console.error(`"${name}" is not a test database.`); process.exit(1); }
url.pathname = '/tracker';
const db = new pg.Client({ connectionString: url.href });
await db.connect();
await db.query(`drop database if exists ${name} with (force)`);
await db.query(`create database ${name}`);
await db.end();
