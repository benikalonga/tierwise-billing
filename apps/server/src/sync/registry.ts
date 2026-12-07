import { billingCommands } from '../domain/billing';
import type { CommandRegistry } from './engine';

export const registry: CommandRegistry = {
  ...billingCommands,
};
