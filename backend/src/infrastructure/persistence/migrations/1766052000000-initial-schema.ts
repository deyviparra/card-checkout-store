import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The whole schema, written by hand so every rule can be read and defended (D-037).
 * The domain already enforces these rules; the constraints are a second barrier, so a bug can never
 * store negative stock, a total that does not add up or a status we do not know.
 */
export class InitialSchema1766052000000 implements MigrationInterface {
  name = 'InitialSchema1766052000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE products (
        id             uuid         PRIMARY KEY,
        name           varchar(120) NOT NULL,
        description    text         NOT NULL,
        price_in_cents integer      NOT NULL CHECK (price_in_cents > 0),
        stock          integer      NOT NULL CHECK (stock >= 0),
        image_url      varchar(500) NOT NULL,
        created_at     timestamptz  NOT NULL DEFAULT now(),
        updated_at     timestamptz  NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE customers (
        id         uuid         PRIMARY KEY,
        email      varchar(254) NOT NULL UNIQUE,
        full_name  varchar(120) NOT NULL,
        phone      varchar(30)  NOT NULL,
        created_at timestamptz  NOT NULL
      )
    `);

    await queryRunner.query(`
      CREATE TABLE transactions (
        id                    uuid        PRIMARY KEY,
        reference             varchar(64) NOT NULL UNIQUE,
        idempotency_key       varchar(64) NOT NULL UNIQUE,
        customer_id           uuid        NOT NULL REFERENCES customers (id),
        status                varchar(16) NOT NULL
          CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR')),
        subtotal_in_cents     integer     NOT NULL CHECK (subtotal_in_cents > 0),
        base_fee_in_cents     integer     NOT NULL CHECK (base_fee_in_cents >= 0),
        delivery_fee_in_cents integer     NOT NULL CHECK (delivery_fee_in_cents >= 0),
        total_in_cents        integer     NOT NULL,
        currency              char(3)     NOT NULL,
        external_id           varchar(64) UNIQUE,
        card_brand            varchar(20) NOT NULL,
        card_last_four        char(4)     NOT NULL,
        status_message        text,
        created_at            timestamptz NOT NULL,
        finalized_at          timestamptz,
        CONSTRAINT transactions_total_adds_up
          CHECK (total_in_cents = subtotal_in_cents + base_fee_in_cents + delivery_fee_in_cents),
        CONSTRAINT transactions_final_status_has_date
          CHECK ((status = 'PENDING') = (finalized_at IS NULL))
      )
    `);
    await queryRunner.query(
      'CREATE INDEX transactions_customer_id_idx ON transactions (customer_id)',
    );

    await queryRunner.query(`
      CREATE TABLE transaction_items (
        transaction_id      uuid     NOT NULL REFERENCES transactions (id) ON DELETE CASCADE,
        product_id          uuid     NOT NULL REFERENCES products (id),
        position            smallint NOT NULL,
        quantity            integer  NOT NULL CHECK (quantity BETWEEN 1 AND 99),
        unit_price_in_cents integer  NOT NULL CHECK (unit_price_in_cents > 0),
        PRIMARY KEY (transaction_id, product_id)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX transaction_items_product_id_idx ON transaction_items (product_id)',
    );

    await queryRunner.query(`
      CREATE TABLE deliveries (
        id             uuid         PRIMARY KEY,
        transaction_id uuid         NOT NULL UNIQUE REFERENCES transactions (id),
        status         varchar(20)  NOT NULL
          CHECK (status IN ('PENDING_PAYMENT', 'READY_TO_SHIP', 'SHIPPED', 'DELIVERED', 'CANCELLED')),
        recipient_name varchar(120) NOT NULL,
        phone          varchar(30)  NOT NULL,
        address_line   varchar(200) NOT NULL,
        city           varchar(80)  NOT NULL,
        region         varchar(80)  NOT NULL,
        created_at     timestamptz  NOT NULL,
        updated_at     timestamptz  NOT NULL
      )
    `);

    // No foreign key to transactions: an event is recorded before we know whether it matches one.
    await queryRunner.query(`
      CREATE TABLE payment_events (
        id                      uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        event_type              varchar(64)  NOT NULL,
        external_transaction_id varchar(64)  NOT NULL,
        reference               varchar(64)  NOT NULL,
        checksum                varchar(128) NOT NULL UNIQUE,
        payload                 jsonb        NOT NULL,
        received_at             timestamptz  NOT NULL
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Reverse order: a table is dropped only after the tables that point to it.
    await queryRunner.query('DROP TABLE payment_events');
    await queryRunner.query('DROP TABLE deliveries');
    await queryRunner.query('DROP TABLE transaction_items');
    await queryRunner.query('DROP TABLE transactions');
    await queryRunner.query('DROP TABLE customers');
    await queryRunner.query('DROP TABLE products');
  }
}
