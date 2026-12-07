import { graphql } from 'graphql';
import { schema } from './schema';
import { rootValue } from './resolvers';
import type { ResolverContext } from './core';

interface GraphqlEvent {
  query: string;
  variables?: Record<string, unknown>;
  context?: ResolverContext;
}

export const handler = async (event: GraphqlEvent) => {
  const result = await graphql({
    schema,
    source: event.query,
    rootValue,
    variableValues: event.variables,
    contextValue: event.context,
  });

  if (result.errors) {
    for (const err of result.errors) {
      console.error(err);
    }
  }

  return result;
};
