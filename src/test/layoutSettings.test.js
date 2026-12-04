'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function extensionSettings(workspaceValue) {
    let globalValue = 'bottom';
    let onChange;
    const updates = [];
    const config = {
        get: () => workspaceValue === undefined ? globalValue : workspaceValue,
        inspect: () => ({ workspaceValue }),
        update: async (key, value, target) => {
            updates.push({ key, value, target });
            if (target === 2) workspaceValue = value;
            else globalValue = value;
            onChange({ affectsConfiguration: name => name === 'Drakonwidget.' + key });
        }
    };
    const vscode = {
        workspace: {
            getConfiguration: () => config,
            onDidChangeConfiguration: callback => { onChange = callback; },
            fs: { readFile: async () => Buffer.from(fs.readFileSync(path.join(__dirname, '../../templates/editor.html'))) }
        },
        window: { createOutputChannel: () => ({}), registerCustomEditorProvider: () => ({}),
            showInformationMessage: () => {}, onDidChangeActiveColorTheme: () => ({}) },
        commands: { registerCommand: () => ({}) },
        Uri: { joinPath: () => '' }, ConfigurationTarget: { Global: 1, Workspace: 2 }
    };
    const module = { exports: {} };
    const context = {
        module, exports: module.exports, Buffer, console,
        require: name => name === 'vscode' ? vscode : name.startsWith('.') ? {} : require(name)
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../extension.js'), 'utf8') +
        '\nlog = function () {}; updateThemeForAllPanels = function () {};\n' +
        'module.exports.settingsTest = { DEP, toggleBranchIconAlignment, getWebviewContent };', context);
    module.exports.activate({ subscriptions: [] });
    return { ...module.exports.settingsTest, updates };
}

describe('layout settings in VS Code', () => {
    it('rebuilds the webview layout without changing the diagram or undo history', () => {
        const source = fs.readFileSync(path.join(__dirname, '../drakonwidget/js/main.js'), 'utf8');
        const start = source.indexOf('function eventListener(event)');
        const end = source.indexOf('\nfunction ', start + 1);
        let redraws = 0;
        const edit = { diagram: { items: { a: { type: 'action' } } }, undo: ['original'] };
        const before = JSON.stringify(edit);
        const context = { m: { drakon: { config: { branchIconAlignment: 'bottom' }, edit,
            redraw: () => { redraws++; } } } };
        vm.runInNewContext(source.slice(start, end), context);
        context.eventListener({ data: { command: 'setBranchIconAlignment', alignment: 'top' } });
        assert.equal(context.m.drakon.config.branchIconAlignment, 'top');
        assert.equal(redraws, 1);
        assert.equal(JSON.stringify(edit), before);
        context.eventListener({ data: { command: 'setBranchIconAlignment', alignment: 'top' } });
        assert.equal(redraws, 1);
    });

    it('saves the preference and broadcasts both directions to every open panel', async () => {
        const extension = extensionSettings();
        const messages = [[], []];
        messages.forEach(list => extension.DEP.activeWebviews.add({ webview: { postMessage: message => list.push(message) } }));
        await extension.toggleBranchIconAlignment();
        await extension.toggleBranchIconAlignment();
        for (const list of messages) {
            assert.deepEqual(list.map(message => message.alignment), ['top', 'bottom']);
            assert.ok(list.every(message => message.command === 'setBranchIconAlignment'));
        }
        assert.equal(extension.updates[0].target, 1);
    });

    it('updates an existing workspace override so the command takes effect', async () => {
        const extension = extensionSettings('bottom');
        await extension.toggleBranchIconAlignment();
        assert.equal(extension.updates[0].target, 2);
        assert.equal(extension.updates[0].value, 'top');
    });

    it('embeds the current preference when creating or reopening an editor', async () => {
        const extension = extensionSettings();
        await extension.toggleBranchIconAlignment();
        const html = await extension.getWebviewContent({ extensionUri: '' }, 'resources', '', 'test');
        assert.ok(html.includes('const INITIAL_BRANCH_ICON_ALIGNMENT = "top";'));
        assert.ok(!html.includes('${branchIconAlignment}'));
    });
});
