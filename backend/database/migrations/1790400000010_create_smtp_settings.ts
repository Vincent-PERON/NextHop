import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('smtp_settings', (t) => {
      t.integer('id').unsigned().primary()
      t.boolean('enabled').notNullable().defaultTo(false)
      t.string('host', 253).notNullable()
      t.integer('port').unsigned().notNullable().defaultTo(587)
      t.enum('security', ['none', 'starttls', 'tls']).notNullable().defaultTo('starttls')
      t.string('username', 254).nullable()
      t.text('password_enc').nullable()
      t.string('from_email', 254).notNullable()
      t.string('from_name', 100).nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable('smtp_settings')
  }
}
