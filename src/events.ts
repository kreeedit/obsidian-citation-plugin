/**
 * Defines an event manager for the citations plugin.
 */

import { Events, EventRef } from 'obsidian';

export default class CitationEvents extends Events {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(name: 'library-load-start', callback: () => any, ctx?: any): EventRef;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(name: 'library-load-complete', callback: () => any, ctx?: any): EventRef;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(name: string, callback: (...data: any[]) => any, ctx?: any): EventRef {
    return super.on(name, callback, ctx);
  }

  trigger(name: 'library-load-start'): void;
  trigger(name: 'library-load-complete'): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  trigger(name: string, ...data: any[]): void {
    super.trigger(name, ...data);
  }
}
