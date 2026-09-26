import { BaseSchema } from '@adonisjs/lucid/schema'

const simple = (t: any) => {
  t.increments('id')
  t.string('name', 100).notNullable().unique()
  t.string('slug', 100).notNullable().unique()
  t.string('description', 200).nullable()
}

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('manufacturers', (t) => {
      simple(t)
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    this.schema.createTable('device_roles', (t) => {
      simple(t)
      t.string('color', 6).notNullable().defaultTo('9e9e9e')
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    this.schema.createTable('rack_roles', (t) => {
      simple(t)
      t.string('color', 6).notNullable().defaultTo('9e9e9e')
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    this.schema.createTable('device_types', (t) => {
      t.increments('id')
      t.integer('manufacturer_id').unsigned().notNullable().references('id').inTable('manufacturers').onDelete('RESTRICT')
      t.string('model', 100).notNullable()
      t.string('slug', 100).notNullable()
      t.decimal('u_height', 4, 1).notNullable().defaultTo(1)
      t.boolean('is_full_depth').notNullable().defaultTo(true)
      t.string('part_number', 100).nullable()
      t.enum('airflow', ['front-to-rear', 'rear-to-front', 'left-to-right', 'right-to-left', 'side-to-rear', 'passive']).nullable()
      t.string('description', 200).nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['manufacturer_id', 'model'])
      t.unique(['manufacturer_id', 'slug'])
    })

    this.schema.createTable('racks', (t) => {
      t.increments('id')
      t.string('name', 100).notNullable()
      t.integer('site_id').unsigned().notNullable().references('id').inTable('sites').onDelete('RESTRICT')
      t.string('facility_id', 50).nullable()
      t.enum('status', ['active', 'planned', 'reserved', 'available', 'deprecated']).notNullable().defaultTo('active')
      t.integer('role_id').unsigned().nullable().references('id').inTable('rack_roles').onDelete('SET NULL')
      t.string('serial', 50).nullable()
      t.string('asset_tag', 50).nullable().unique()
      t.enum('form_factor', ['2-post-frame', '4-post-frame', '4-post-cabinet', 'wall-frame', 'wall-cabinet']).nullable()
      t.smallint('width').notNullable().defaultTo(19)
      t.smallint('u_height').unsigned().notNullable().defaultTo(42)
      t.smallint('starting_unit').unsigned().notNullable().defaultTo(1)
      t.boolean('desc_units').notNullable().defaultTo(false)
      t.integer('outer_width').unsigned().nullable()
      t.integer('outer_depth').unsigned().nullable()
      t.enum('outer_unit', ['mm', 'in']).nullable()
      t.decimal('weight', 8, 2).nullable()
      t.decimal('max_weight', 8, 2).nullable()
      t.enum('weight_unit', ['kg', 'g', 'lb', 'oz']).nullable()
      t.integer('mounting_depth').unsigned().nullable()
      t.text('comments').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['site_id', 'name'])
      t.unique(['site_id', 'facility_id'])
    })

    this.schema.createTable('rack_reservations', (t) => {
      t.increments('id')
      t.integer('rack_id').unsigned().notNullable().references('id').inTable('racks').onDelete('CASCADE')
      t.text('units').notNullable()
      t.integer('user_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL')
      t.string('description', 200).notNullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    this.schema.createTable('devices', (t) => {
      t.increments('id')
      t.string('name', 100).nullable()
      t.integer('device_type_id').unsigned().notNullable().references('id').inTable('device_types').onDelete('RESTRICT')
      t.integer('role_id').unsigned().notNullable().references('id').inTable('device_roles').onDelete('RESTRICT')
      t.integer('site_id').unsigned().notNullable().references('id').inTable('sites').onDelete('RESTRICT')
      t.integer('rack_id').unsigned().nullable().references('id').inTable('racks').onDelete('SET NULL')
      t.decimal('position', 5, 1).nullable()
      t.enum('face', ['front', 'rear']).nullable()
      t.enum('status', ['active', 'planned', 'staged', 'failed', 'inventory', 'decommissioning', 'offline']).notNullable().defaultTo('active')
      t.string('serial', 50).nullable()
      t.string('asset_tag', 50).nullable().unique()
      t.string('management_ip', 45).nullable()
      t.enum('snmp_version', ['1', '2c']).nullable()
      t.text('snmp_community_enc').nullable()
      t.string('description', 200).nullable()
      t.text('comments').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['site_id', 'name'])
      t.index(['rack_id', 'face'])
    })
  }

  async down() {
    for (const t of ['devices', 'rack_reservations', 'racks', 'device_types', 'rack_roles', 'device_roles', 'manufacturers']) {
      this.schema.dropTable(t)
    }
  }
}
