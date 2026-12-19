import { FileRepository } from './adapter-interfaces/FileRepository';
import { EntityDefinitionRepository } from './adapter-interfaces/EntityRelationDefinitionRepository';
import { EntityDefinition } from '../entities/EntityDefinition';
import { shouldBeNever } from '../../_shared/utility';
import {
  EntityPropertyDefinition,
  EntityPropertyDefinitionPrimitive,
  EntityPropertyDefinitionReferencedObject,
} from '../entities/EntityPropertyDefinition';
import { StringConvertor } from './adapter-interfaces/StringConvertor';
const ERROR_TYPES = ['UNKNOWN_RUNTIME', 'PERMISSION_DENIED', 'NOT_FOUND'];

export class GenerateGraphqlSchemaUseCase {
  constructor(
    readonly fileRepository: FileRepository,
    readonly entityDefinitionRepository: EntityDefinitionRepository,
    readonly stringConvertor: StringConvertor,
  ) {}

  run = async (
    domainEntitiesDirectoryPath: string,
    ignorePropertyNamesForCreation: string[],
    ignorePropertyNamesForUpdate: string[],
    outputGraphqlSchemaPath: string | null,
  ): Promise<string> => {
    const entityDefinitions: EntityDefinition[] =
      await this.entityDefinitionRepository.find(domainEntitiesDirectoryPath);

    const schema = `${this.generateErrorTypes(entityDefinitions)}
${this.generateTypes(entityDefinitions)}
${this.generateQuery(entityDefinitions)}
${this.generateMutation(
  entityDefinitions,
  ignorePropertyNamesForCreation,
  ignorePropertyNamesForUpdate,
)}
`.trim();
    if (outputGraphqlSchemaPath) {
      await this.fileRepository.save(outputGraphqlSchemaPath, schema);
    }
    return schema;
  };
  generateTypes = (entityDefinitions: EntityDefinition[]): string => {
    const typeDefs: string[] = [];
    typeDefs.push(`scalar Date\n\n`);

    for (const entity of entityDefinitions) {
      const properties: string[] = [];
      const generatedFieldNames = new Set<string>();

      for (const property of entity.properties) {
        const name = property.name;
        if (generatedFieldNames.has(name)) {
          throw new Error(
            `Entity "${entity.name}" generates duplicate GraphQL field "${name}"; rename the properties that map to it`,
          );
        }
        generatedFieldNames.add(name);
        let type: string;
        if (property.isReference) {
          type = property.isArray
            ? `[String!]${property.isNullable ? '' : '!'}`
            : `String${property.isNullable ? '' : '!'}`;
        } else if (property.propertyType === 'Id' || name === 'id') {
          type = 'ID!';
        } else if (property.propertyType === 'typedStruct') {
          type = property.isArray
            ? `[String!]${property.isNullable ? '' : '!'}`
            : `String${property.isNullable ? '' : '!'}`;
        } else {
          const graphQLType = this.mapToGraphQLType(entity, property);
          type = property.isArray
            ? `[${graphQLType}!]${property.isNullable ? '' : '!'}`
            : `${graphQLType}${property.isNullable ? '' : '!'}`;
        }
        properties.push(`  ${name}: ${type}`);
        if (property.isReference) {
          const resolvedPropertyName = property.isArray
            ? property.name.replace(/Ids?$/, '') + 'List'
            : property.name.replace(/Id$/, '');
          if (generatedFieldNames.has(resolvedPropertyName)) {
            throw new Error(
              `Entity "${entity.name}" generates duplicate GraphQL field "${resolvedPropertyName}"; rename the properties that map to it`,
            );
          }
          generatedFieldNames.add(resolvedPropertyName);
          properties.push(
            `  ${resolvedPropertyName}: ${
              property.isArray
                ? `[${property.targetEntityDefinitionName}Result!]!`
                : `${property.targetEntityDefinitionName}Result!`
            }`,
          );
        }
      }

      const relatedEntities = entityDefinitions.flatMap((relatedEntity) =>
        relatedEntity.properties
          .filter(
            (
              relatedProperty,
            ): relatedProperty is EntityPropertyDefinitionReferencedObject =>
              relatedProperty.isReference &&
              relatedProperty.targetEntityDefinitionName === entity.name,
          )
          .map((relatedProperty) =>
            relatedProperty.isUnique && !relatedProperty.isArray
              ? `  ${this.uncapitalize(relatedEntity.name)}: ${
                  relatedEntity.name
                }`
              : relatedProperty.isArray
                ? `  ${this.uncapitalize(relatedEntity.name)}${this.capitalize(
                    relatedProperty.name.replace(/Ids?$/, ''),
                  )}List: ${relatedEntity.name}ListResult!`
                : `  ${
                    relatedProperty.name.replace(/Id$/, '') !==
                    this.stringConvertor.camelCase(entity.name)
                      ? `${relatedProperty.name.replace(/Id$/, '')}${
                          relatedEntity.name
                        }`
                      : this.uncapitalize(relatedEntity.name)
                  }List: ${relatedEntity.name}ListResult!`,
          ),
      );

      typeDefs.push(`type ${entity.name} {
${properties.join('\n')}${
        relatedEntities.length > 0 ? '\n' + relatedEntities.join('\n') : ``
      }
}
`);
      typeDefs.push(`${entity.properties
        .filter(
          (p): p is EntityPropertyDefinitionPrimitive =>
            !p.isReference &&
            p.propertyType !== 'Id' &&
            p.propertyType !== 'typedStruct',
        )
        .filter(
          (
            p,
          ): p is EntityPropertyDefinitionPrimitive & {
            acceptableValues: [];
          } => !!p.acceptableValues && p.acceptableValues?.length > 0,
        )
        .map(
          (p) => `enum ${entity.name}${this.stringConvertor.pascalCase(
            p.name,
          )}Type {
${p.acceptableValues
  .map((v) => `  ${v ? this.stringConvertor.screamSnakeCase(v) : 'EMPTY'}`)
  .join('\n')}
}`,
        )
        .join('\n')}
`);
    }

    return typeDefs.join('');
  };
  capitalize = (str: string): string => {
    if (str.length === 0) {
      return str;
    }
    return str[0].toUpperCase() + str.slice(1);
  };

  uncapitalize = (str: string): string => {
    return str.charAt(0).toLowerCase() + str.slice(1);
  };
  generateQuery = (entityDefinitions: EntityDefinition[]): string => {
    const resultTypes: string[] = [];
    for (const entity of entityDefinitions) {
      const resultType = `union ${entity.name}Result =
    ${entity.name}
  | ErrorNotFound
  | ErrorPermissionDenied
  | ErrorUnknownRuntime
  | Error${entity.name}NotFound${entity.properties
    .filter((p): p is EntityPropertyDefinitionReferencedObject => p.isReference)
    .reduce((prev: EntityPropertyDefinitionReferencedObject[], curr) => {
      if (
        curr.targetEntityDefinitionName === entity.name ||
        prev.find(
          (p) =>
            p.targetEntityDefinitionName === curr.targetEntityDefinitionName,
        )
      ) {
        return prev;
      }
      return [...prev, curr];
    }, [])
    .map((p) => `\n  | Error${p.targetEntityDefinitionName}NotFound`)
    .join('')}

type ${entity.name}List {
  itemList: [${entity.name}!]!
  total: Int!
}

union ${entity.name}ListResult =
    ${entity.name}List
  | ErrorNotFound
  | ErrorPermissionDenied
  | ErrorUnknownRuntime${entity.properties
    .filter((p): p is EntityPropertyDefinitionReferencedObject => p.isReference)
    .reduce((prev: EntityPropertyDefinitionReferencedObject[], curr) => {
      if (
        curr.targetEntityDefinitionName === entity.name ||
        prev.find(
          (p) =>
            p.targetEntityDefinitionName === curr.targetEntityDefinitionName,
        )
      ) {
        return prev;
      }
      return [...prev, curr];
    }, [])

    .map((p) => `\n  | Error${p.targetEntityDefinitionName}NotFound`)
    .join('')}
`;
      resultTypes.push(resultType);
    }

    const queryMethods = entityDefinitions.map((entity) => {
      const queryListParameter = entity.properties.find(
        (p) => p.isReference && (!p.isUnique || p.isArray),
      )
        ? `(${entity.properties
            .filter(
              (p): p is EntityPropertyDefinitionReferencedObject =>
                p.isReference && (!p.isUnique || p.isArray === true),
            )
            .map((p) => `${p.name}: ${p.isArray ? '[ID!]' : 'ID'}`)
            .join(', ')})`
        : ``;
      const queryOneParameters = entity.properties.filter(
        (p) =>
          p.name === 'id' ||
          (p.isReference && p.isUnique && !p.isNullable && !p.isArray),
      );
      return `${
        queryOneParameters.length === 0
          ? ''
          : queryOneParameters.length === 1
            ? `  ${this.uncapitalize(entity.name)}(${
                queryOneParameters[0].name
              }: ID!): ${entity.name}Result!\n`
            : `  ${this.uncapitalize(entity.name)}(${queryOneParameters
                .map((p) => `${p.name}: ID`)
                .join(', ')}): ${entity.name}Result!\n`
      }  ${this.uncapitalize(entity.name)}List${queryListParameter}: ${
        entity.name
      }ListResult!`;
    });

    const query = `${resultTypes.join(`\n`)}
type Query {
${queryMethods.join('\n')}
}
`;
    return query;
  };
  generateErrorTypes = (entityDefinitions: EntityDefinition[]): string => {
    const errors = [
      ...ERROR_TYPES,
      ...entityDefinitions.map(
        (entity) =>
          `${this.pascalCaseToScreamingSnakeCase(entity.name)}_NOT_FOUND`,
      ),
    ];
    const errorTypes: string[] = [];
    for (const error of errors) {
      errorTypes.push(`type Error${this.snakeCaseToPascalCase(error)} {
  errorCode: ErrorCode!
  message: String
  stack: String
}
`);
    }
    return `enum ErrorCode {
${errors.map((error) => `  ${error}`).join(`\n`)}
}

type Error {
  errorCode: ErrorCode!
  message: String
  stack: String
}

${errorTypes.join('\n')}`;
  };
  generateMutation = (
    entityDefinitions: EntityDefinition[],
    ignorePropertyNamesForCreation: string[],
    ignorePropertyNamesForUpdate: string[],
  ): string => {
    const mutationTypes: string[] = [];
    for (const entity of entityDefinitions) {
      const uncapitalizedEntityName = this.uncapitalize(entity.name);
      const generateLineForPropertyFromEntityPropertyDefinition = (
        property: EntityPropertyDefinition,
      ): string => {
        if (property.isReference) {
          const type = property.isArray
            ? `[String!]${property.isNullable ? '' : '!'}`
            : `String${property.isNullable ? '' : '!'}`;
          return `  ${property.name}: ${type}`;
        } else if (property.propertyType === 'Id' || property.name === 'id') {
          return '  id: ID!';
        } else if (property.propertyType === 'typedStruct') {
          const type = property.isArray
            ? `[String!]${property.isNullable ? '' : '!'}`
            : `String${property.isNullable ? '' : '!'}`;
          return `  ${property.name}: ${type}`;
        } else {
          const graphQLType = this.mapToGraphQLType(entity, property);
          const type = property.isArray
            ? `[${graphQLType}!]${property.isNullable ? '' : '!'}`
            : `${graphQLType}${property.isNullable ? '' : '!'}`;
          return `  ${property.name}: ${type}`;
        }
      };
      const propertiesForCreation = entity.properties
        .filter(
          (property) => !ignorePropertyNamesForCreation.includes(property.name),
        )
        .map((property) =>
          generateLineForPropertyFromEntityPropertyDefinition(property),
        )
        .join('\n');

      const propertiesForUpdate = entity.properties
        .filter(
          (property) => !ignorePropertyNamesForUpdate.includes(property.name),
        )
        .map((property) =>
          generateLineForPropertyFromEntityPropertyDefinition(property),
        )
        .join('\n');
      const notFoundErrorForCreation = entity.properties
        .filter(
          (p): p is EntityPropertyDefinitionReferencedObject => p.isReference,
        )
        .reduce((prev: EntityPropertyDefinitionReferencedObject[], curr) => {
          if (
            prev.find(
              (p) =>
                p.targetEntityDefinitionName ===
                curr.targetEntityDefinitionName,
            )
          ) {
            return prev;
          }
          return [...prev, curr];
        }, [])
        .map((p) => `\n  | Error${p.targetEntityDefinitionName}NotFound`)
        .join('');

      const notFoundErrorForUpdate = entity.properties
        .filter(
          (p): p is EntityPropertyDefinitionReferencedObject => p.isReference,
        )
        .reduce((prev: EntityPropertyDefinitionReferencedObject[], curr) => {
          if (
            curr.targetEntityDefinitionName === entity.name ||
            prev.find(
              (p) =>
                p.targetEntityDefinitionName ===
                curr.targetEntityDefinitionName,
            )
          ) {
            return prev;
          }
          return [...prev, curr];
        }, [])
        .map((p) => `\n  | Error${p.targetEntityDefinitionName}NotFound`)
        .join('');

      const mutationType = `input Create${entity.name}Input {
${propertiesForCreation}
  clientMutationId: ID
}

type Create${entity.name}Payload {
  ${uncapitalizedEntityName}: ${entity.name}!
  clientMutationId: ID
}

union Create${entity.name}PayloadResult =
    Create${entity.name}Payload
  | ErrorNotFound
  | ErrorPermissionDenied
  | ErrorUnknownRuntime${notFoundErrorForCreation}

input Update${entity.name}Input {
${propertiesForUpdate}
  clientMutationId: ID
}

type Update${entity.name}Payload {
  ${uncapitalizedEntityName}: ${entity.name}!
  clientMutationId: ID
}

union Update${entity.name}PayloadResult =
    Update${entity.name}Payload
  | ErrorNotFound
  | ErrorPermissionDenied
  | ErrorUnknownRuntime
  | Error${entity.name}NotFound${notFoundErrorForUpdate}

input Delete${entity.name}Input {
  id: ID!
  clientMutationId: ID
}

type Delete${entity.name}Payload {
  id: ID!
  clientMutationId: ID
}

union Delete${entity.name}PayloadResult =
    Delete${entity.name}Payload
  | ErrorNotFound
  | ErrorUnknownRuntime
  | ErrorPermissionDenied
  | Error${entity.name}NotFound
`;
      mutationTypes.push(mutationType);
    }

    const mutations = entityDefinitions.map((entity) => {
      return `  create${entity.name}(input: Create${entity.name}Input!): Create${entity.name}PayloadResult!
  update${entity.name}(input: Update${entity.name}Input!): Update${entity.name}PayloadResult!
  delete${entity.name}(input: Delete${entity.name}Input!): Delete${entity.name}PayloadResult!`;
    });

    //   const mutations: string[] = [];
    //   for (const entity of entityDefinitions) {
    //     const mutation = `  create${entity.typeName}(input: Create${entity.typeName}Input!): Create${entity.typeName}PayloadResult!
    // update${entity.typeName}(input: Update${entity.typeName}Input!): Update${entity.typeName}PayloadResult!
    // delete${entity.typeName}(input: Delete${entity.typeName}Input!): Delete${entity.typeName}PayloadResult!`;
    //     mutations.push(mutation);
    //   }
    const mutation = `${mutationTypes.join('\n')}
type Mutation {
${mutations.join('\n')}
}`;
    return mutation;
  };
  mapToGraphQLType = (
    entity: EntityDefinition,
    property: EntityPropertyDefinitionPrimitive,
  ): string => {
    if (property.acceptableValues && property.acceptableValues.length > 0) {
      return `${entity.name}${this.stringConvertor.pascalCase(
        property.name,
      )}Type`;
    }
    const propertyType = property.propertyType;
    switch (propertyType) {
      case 'boolean':
        return 'Boolean';
      case 'number':
        return 'Int';
      case 'string':
        return 'String';
      case 'Date':
        return 'Date';
      case 'struct':
        return 'String';
      default:
        shouldBeNever(propertyType);
        throw new Error(
          `Invalid property type: ${JSON.stringify(propertyType)}`,
        );
    }
  };
  snakeCaseToPascalCase = (str: string): string => {
    return str
      .toLowerCase()
      .replace(/_(\w)/g, (_, letter: string) => letter.toUpperCase())
      .replace(/^\w/, (letter) => letter.toUpperCase());
  };
  pascalCaseToScreamingSnakeCase = (str: string): string => {
    return str
      .replace(/([A-Z])/g, '_$1')
      .toUpperCase()
      .replace(/^_/, '');
  };
}
