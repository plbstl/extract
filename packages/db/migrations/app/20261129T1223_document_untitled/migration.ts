#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/27ca3669a8f887afc5a28665629b128536ee232230fd9e601438440588810517/contract';
import startContract from '../../snapshots/27ca3669a8f887afc5a28665629b128536ee232230fd9e601438440588810517/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/320e86435ee19a3a60e4ed6403b7993e527573ae945b66d0a913c3236efa8c8f/contract';
import endContract from '../../snapshots/320e86435ee19a3a60e4ed6403b7993e527573ae945b66d0a913c3236efa8c8f/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'documents',
        column: col('untitled', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
