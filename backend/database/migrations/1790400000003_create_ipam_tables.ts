import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('subnets', (t) => {
      t.increments('id')
      t.integer('site_id').unsigned().notNullable().references('id').inTable('sites').onDelete('RESTRICT')
      t.integer('parent_id').unsigned().nullable().references('id').inTable('subnets').onDelete('RESTRICT')
      t.tinyint('version').unsigned().notNullable()
      t.specificType('network_start', 'DECIMAL(39,0)').notNullable()
      t.specificType('network_end', 'DECIMAL(39,0)').notNullable()
      t.tinyint('mask').unsigned().notNullable()
      t.string('name', 100).nullable()
      t.string('description', 200).nullable()
      t.boolean('is_pool').notNullable().defaultTo(false)
      t.boolean('ping_subnet').notNullable().defaultTo(false)
      t.boolean('discover_subnet').notNullable().defaultTo(false)
      t.boolean('resolve_dns').notNullable().defaultTo(false)
      t.integer('scan_device_id').unsigned().nullable().references('id').inTable('devices').onDelete('SET NULL')
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['site_id', 'version', 'network_start', 'mask'])
      t.index(['version', 'network_start'])
    })

    this.schema.createTable('ip_addresses', (t) => {
      t.increments('id')
      t.integer('subnet_id').unsigned().notNullable().references('id').inTable('subnets').onDelete('CASCADE')
      t.specificType('address', 'DECIMAL(39,0)').notNullable()
      t.string('hostname', 253).nullable()
      t.string('description', 200).nullable()
      t.string('mac', 17).nullable()
      t.string('owner', 100).nullable()
      t.enum('state', ['active', 'reserved', 'offline', 'dhcp']).notNullable().defaultTo('active')
      t.text('note').nullable()
      t.integer('device_id').unsigned().nullable().references('id').inTable('devices').onDelete('SET NULL')
      t.boolean('exclude_ping').notNullable().defaultTo(false)
      t.timestamp('last_seen').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['subnet_id', 'address'])
      t.index(['hostname'])
      t.index(['mac'])
    })

    this.schema.createTable('scans', (t) => {
      t.increments('id')
      t.integer('subnet_id').unsigned().notNullable().references('id').inTable('subnets').onDelete('CASCADE')
      t.enum('type', ['ping', 'nmap', 'snmp']).notNullable()
      t.enum('status', ['pending', 'running', 'completed', 'failed']).notNullable().defaultTo('pending')
      t.integer('total').unsigned().notNullable().defaultTo(0)
      t.integer('alive').unsigned().notNullable().defaultTo(0)
      t.text('results').nullable()
      t.string('error', 300).nullable()
      t.integer('user_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL')
      t.timestamp('started_at').nullable()
      t.timestamp('finished_at').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    this.schema.createTable('audit_logs', (t) => {
      t.increments('id')
      t.integer('user_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL')
      t.string('action', 20).notNullable()
      t.string('entity_type', 50).notNullable()
      t.integer('entity_id').unsigned().nullable()
      t.text('changes').nullable()
      t.string('ip', 45).nullable()
      t.timestamp('created_at').notNullable()
      t.index(['entity_type', 'entity_id'])
    })
  }

  async down() {
    for (const t of ['audit_logs', 'scans', 'ip_addresses', 'subnets']) this.schema.dropTable(t)
  }
}
