import { describe, expect, it } from 'vitest';
import {
  ARCHITECTURE_EDGES,
  ARCHITECTURE_NODES,
  SCHEMA_OWNER_OPTIONS,
} from './architecture';
import {
  getArchitectureEdgeLabel,
  getSchemaOwnerOption,
  isArchitectureEdgeActive,
  isArchitectureNodeActive,
} from '../lib/architecture';
import { GITHUB_REPO_URL } from '../lib/github';
import type { ArchitectureEdge, SchemaOwnerId } from '../types/architecture';

function activeRouteEdgeIds(
  schemaOwner: SchemaOwnerId = 'public',
): string[] {
  return ARCHITECTURE_EDGES.filter(
    (edge) =>
      edge.variant === 'route' &&
      isArchitectureEdgeActive(edge, schemaOwner),
  ).map((edge) => edge.id);
}

function activeEdgeIds(schemaOwner: SchemaOwnerId): string[] {
  return ARCHITECTURE_EDGES.filter((edge) =>
    isArchitectureEdgeActive(edge, schemaOwner),
  ).map((edge) => edge.id);
}

describe('architecture graph', () => {
  it('has unique nodes and every edge points to an existing node', () => {
    const nodeIds = ARCHITECTURE_NODES.map((node) => node.id);
    expect(new Set(nodeIds).size).toBe(nodeIds.length);

    for (const edge of ARCHITECTURE_EDGES) {
      expect(nodeIds).toContain(edge.from);
      expect(nodeIds).toContain(edge.to);
    }
  });

  it('provides full details for every clickable node', () => {
    for (const node of ARCHITECTURE_NODES) {
      expect(node.keyItems.length).toBeGreaterThan(0);
      expect(node.footer.length).toBeGreaterThan(0);
      expect(node.githubUrl.startsWith(GITHUB_REPO_URL)).toBe(true);

      for (const item of node.keyItems) {
        expect(item.href.startsWith(GITHUB_REPO_URL)).toBe(true);
      }
    }
  });

  it('has the single initial-load data route', () => {
    const initialLoad = activeRouteEdgeIds('public');

    expect(initialLoad).toContain('migration-to-postgres');
    expect(initialLoad).toContain('source-to-migration');
    expect(initialLoad).not.toContain('migration-to-map');
    expect(initialLoad).not.toContain('map-to-postgres');
  });

  it('keeps the data route label', () => {
    const sourceEdge = ARCHITECTURE_EDGES.find(
      (edge) => edge.id === 'source-to-migration',
    ) as ArchitectureEdge;

    expect(getArchitectureEdgeLabel(sourceEdge)).toBe('JDBC · keyset');
  });

  it('selects exactly one schema owner path', () => {
    const publicEdges = activeEdgeIds('public');
    const autoMigrationEdges = activeEdgeIds('auto_migration');

    expect(publicEdges).toContain('app-postgres');
    expect(publicEdges).not.toContain('source-to-schema');
    expect(publicEdges).not.toContain('schema-to-postgres');

    expect(autoMigrationEdges).not.toContain('app-postgres');
    expect(autoMigrationEdges).toContain('source-to-schema');
    expect(autoMigrationEdges).toContain('schema-to-postgres');

    expect(publicEdges).toContain('source-to-migration');
    expect(autoMigrationEdges).toContain('source-to-migration');
  });

  it('marks the inactive schema module while keeping it inspectable', () => {
    const postgresModule = ARCHITECTURE_NODES.find(
      (node) => node.id === 'module-postgres',
    );
    const schemaModule = ARCHITECTURE_NODES.find(
      (node) => node.id === 'module-schema-migration',
    );

    if (!postgresModule || !schemaModule) {
      throw new Error('Ожидаемые узлы архитектуры не найдены');
    }

    expect(isArchitectureNodeActive(postgresModule, 'public')).toBe(true);
    expect(isArchitectureNodeActive(postgresModule, 'auto_migration')).toBe(
      false,
    );
    expect(isArchitectureNodeActive(schemaModule, 'public')).toBe(false);
    expect(isArchitectureNodeActive(schemaModule, 'auto_migration')).toBe(
      true,
    );
  });

  it('keeps both schema owner options and their order', () => {
    expect(SCHEMA_OWNER_OPTIONS.map((option) => option.id)).toEqual([
      'public',
      'auto_migration',
    ]);
    expect(getSchemaOwnerOption('auto_migration').ownerModule).toBe(
      'module-schema-migration',
    );
  });
});
