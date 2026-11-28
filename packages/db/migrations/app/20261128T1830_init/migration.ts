#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/27ca3669a8f887afc5a28665629b128536ee232230fd9e601438440588810517/contract';
import endContract from '../../snapshots/27ca3669a8f887afc5a28665629b128536ee232230fd9e601438440588810517/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'documents',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', {
            notNull: true,
            default: fn(sql`(gen_random_uuid())::text`),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'documents_type_check_60703fef',
            sql`"type" IN ('invoice', 'lease', 'market_report')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'extracted_values',
        columns: [
          col('change', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('field', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('gap_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', {
            notNull: true,
            default: fn(sql`(gen_random_uuid())::text`),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('previous_value_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('quote', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('value', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('version_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'extracted_values_change_check_386f1fd8',
            sql`"change" IN ('new', 'unchanged', 'changed')`,
          ),
          checkExpression(
            'extracted_values_type_check_0bccc45f',
            sql`"type" IN ('string', 'date', 'money', 'number', 'percent')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'extraction_attempts',
        columns: [
          col('attempt', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('finished_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', {
            notNull: true,
            default: fn(sql`(gen_random_uuid())::text`),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('model', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('outcome', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('prompt', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('response', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('started_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('version_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'extraction_attempts_outcome_check_b673528a',
            sql`"outcome" IN ('running', 'succeeded', 'failed', 'abandoned', 'discarded')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'reviews',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('carried_from_review_id', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('value', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('value_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('reviews_action_check_af7cc87f', sql`"action" IN ('approve', 'correct')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'versions',
        columns: [
          col('attempt', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('document_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', {
            notNull: true,
            default: fn(sql`(gen_random_uuid())::text`),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('lease_until', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('lost_leases', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('pdf', 'bytea', { notNull: true, codecRef: { codecId: 'pg/bytea@1' } }),
          col('sha256', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('text', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('text_sha256', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'versions_status_check_cd848e18',
            sql`"status" IN ('queued', 'extracting', 'extracted', 'failed', 'superseded')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'extracted_values',
        constraint: 'extracted_values_version_id_field_key',
        columns: ['version_id', 'field'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'extraction_attempts',
        constraint: 'extraction_attempts_version_id_attempt_key',
        columns: ['version_id', 'attempt'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'versions',
        constraint: 'versions_document_id_number_key',
        columns: ['document_id', 'number'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'extracted_values',
        index: 'extracted_values_previous_value_id_idx_d0dbeb90',
        columns: ['previous_value_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'extracted_values',
        index: 'extracted_values_version_id_idx_2a6112e4',
        columns: ['version_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'extraction_attempts',
        index: 'extraction_attempts_version_id_idx_2a6112e4',
        columns: ['version_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reviews',
        index: 'reviews_carried_from_review_id_idx_30b3d37f',
        columns: ['carried_from_review_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reviews',
        index: 'reviews_value_id_id_idx_932d3360',
        columns: ['value_id', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reviews',
        index: 'reviews_value_id_idx_348f4245',
        columns: ['value_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'versions',
        index: 'versions_document_id_idx_d3d0944e',
        columns: ['document_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'versions',
        index: 'versions_status_lease_until_idx_195c54fb',
        columns: ['status', 'lease_until'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'extracted_values',
        foreignKey: {
          name: 'extracted_values_version_id_fkey',
          columns: ['version_id'],
          references: { schema: 'public', table: 'versions', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'extracted_values',
        foreignKey: {
          name: 'extracted_values_previous_value_id_fkey',
          columns: ['previous_value_id'],
          references: { schema: 'public', table: 'extracted_values', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'extraction_attempts',
        foreignKey: {
          name: 'extraction_attempts_version_id_fkey',
          columns: ['version_id'],
          references: { schema: 'public', table: 'versions', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reviews',
        foreignKey: {
          name: 'reviews_value_id_fkey',
          columns: ['value_id'],
          references: { schema: 'public', table: 'extracted_values', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reviews',
        foreignKey: {
          name: 'reviews_carried_from_review_id_fkey',
          columns: ['carried_from_review_id'],
          references: { schema: 'public', table: 'reviews', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'versions',
        foreignKey: {
          name: 'versions_document_id_fkey',
          columns: ['document_id'],
          references: { schema: 'public', table: 'documents', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
