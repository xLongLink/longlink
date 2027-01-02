/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Primary workbench contribution
import '@/workbench/contrib/terminal/browser/terminal.contribution.js';

// Misc extensions to the workbench contribution
import '@/workbench/contrib/terminal/common/environmentVariable.contribution.js';
import '@/workbench/contrib/terminal/common/terminalExtensionPoints.contribution.js';
import '@/ui/features/terminal/terminalView.js';

// Terminal contributions - Standalone extensions to the terminal, these cannot be imported from the
// primary workbench contribution)
import '@/workbench/contrib/terminalContrib/accessibility/browser/terminal.accessibility.contribution.js';
import '@/workbench/contrib/terminalContrib/autoReplies/browser/terminal.autoReplies.contribution.js';
import '@/workbench/contrib/terminalContrib/developer/browser/terminal.developer.contribution.js';
import '@/workbench/contrib/terminalContrib/environmentChanges/browser/terminal.environmentChanges.contribution.js';
import '@/workbench/contrib/terminalContrib/find/browser/terminal.find.contribution.js';
import '@/workbench/contrib/terminalContrib/commandGuide/browser/terminal.commandGuide.contribution.js';
import '@/workbench/contrib/terminalContrib/history/browser/terminal.history.contribution.js';
import '@/workbench/contrib/terminalContrib/inlineHint/browser/terminal.initialHint.contribution.js';
import '@/workbench/contrib/terminalContrib/links/browser/terminal.links.contribution.js';
import '@/workbench/contrib/terminalContrib/notification/browser/terminal.notification.contribution.js';
import '@/workbench/contrib/terminalContrib/zoom/browser/terminal.zoom.contribution.js';
import '@/workbench/contrib/terminalContrib/stickyScroll/browser/terminal.stickyScroll.contribution.js';
import '@/workbench/contrib/terminalContrib/quickAccess/browser/terminal.quickAccess.contribution.js';
import '@/workbench/contrib/terminalContrib/quickFix/browser/terminal.quickFix.contribution.js';
import '@/workbench/contrib/terminalContrib/resizeDimensionsOverlay/browser/terminal.resizeDimensionsOverlay.contribution.js';
import '@/workbench/contrib/terminalContrib/sendSequence/browser/terminal.sendSequence.contribution.js';
import '@/workbench/contrib/terminalContrib/sendSignal/browser/terminal.sendSignal.contribution.js';
import '@/workbench/contrib/terminalContrib/suggest/browser/terminal.suggest.contribution.js';
import '@/workbench/contrib/terminalContrib/telemetry/browser/terminal.telemetry.contribution.js';
