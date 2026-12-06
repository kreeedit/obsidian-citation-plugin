/**
 * Hackily exposes undocumented parts of the Obsidian implementation for our use.
 */

import { Vault } from 'obsidian';

export interface VaultExt extends Vault {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getConfig(key: string): any;
}
