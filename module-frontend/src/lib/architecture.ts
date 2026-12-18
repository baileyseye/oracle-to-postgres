import type {
  ArchitectureEdge,
  ArchitectureNode,
  SchemaOwnerId,
  SchemaOwnerOption,
} from '../types/architecture';
import { SCHEMA_OWNER_OPTIONS } from '../data/architecture';

export function isArchitectureEdgeActive(
  edge: ArchitectureEdge,
  schemaOwner: SchemaOwnerId,
): boolean {
  return (
    edge.schemaOwners === undefined ||
    edge.schemaOwners.includes(schemaOwner)
  );
}

export function isArchitectureNodeActive(
  node: ArchitectureNode,
  schemaOwner: SchemaOwnerId,
): boolean {
  return (
    node.activeForSchemaOwners === undefined ||
    node.activeForSchemaOwners.includes(schemaOwner)
  );
}

export function getArchitectureEdgeLabel(edge: ArchitectureEdge): string {
  return edge.label ?? '';
}

export function getSchemaOwnerOption(
  schemaOwner: SchemaOwnerId,
): SchemaOwnerOption {
  const option = SCHEMA_OWNER_OPTIONS.find(
    (item) => item.id === schemaOwner,
  );

  if (!option) {
    throw new Error(`Неизвестный владелец схемы: ${schemaOwner}`);
  }

  return option;
}
