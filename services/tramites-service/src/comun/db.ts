import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { ESQUEMA } from '../esquema';

@Injectable()
export class Db implements OnModuleInit, OnApplicationShutdown {
  readonly pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 15 });
  async onModuleInit() { await this.pool.query(ESQUEMA); }
  async onApplicationShutdown() { await this.pool.end(); }

  async filas<T = any>(sql: string, valores: unknown[] = [], c: Pool | PoolClient = this.pool): Promise<T[]> {
    return (await c.query(sql, valores)).rows as T[];
  }
  async una<T = any>(sql: string, valores: unknown[] = [], c: Pool | PoolClient = this.pool): Promise<T | undefined> {
    return (await this.filas<T>(sql, valores, c))[0];
  }
  async transaccion<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const r = await fn(c);
      await c.query('COMMIT');
      return r;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }
}
