import string from '@adonisjs/core/helpers/string'
import { BaseModel } from '@adonisjs/lucid/orm'
import { SnakeCaseNamingStrategy } from '@adonisjs/lucid/orm'

// L'API expose et accepte du snake_case de bout en bout.
class ApiNamingStrategy extends SnakeCaseNamingStrategy {
  serializedName(_model: typeof BaseModel, propertyName: string) {
    return string.snakeCase(propertyName)
  }
}

BaseModel.namingStrategy = new ApiNamingStrategy()
