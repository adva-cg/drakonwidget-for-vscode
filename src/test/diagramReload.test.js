'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../drakonwidget/libs/drakonwidget.js'), 'utf8');
const sandbox = {};
vm.runInNewContext(source.slice(source.indexOf('function edit_tools()'), source.indexOf('function html_0_1()')), sandbox);
const editTools = sandbox.edit_tools();
editTools.utils = {
    clone: value => ({ ...value }),
    deepClone: value => structuredClone(value)
};

function diagram(content, itemId = 'a') {
    return { type: 'drakon', id: 'test.drakon', items: { [itemId]: { type: 'action', content } } };
}

function changeText(edit, itemId, content) {
    edit.save(edit.updateDocument([{ id: itemId, op: 'update', fields: { content } }], [], []));
}

describe('diagram reload in Undo/Redo', () => {
    it('traverses the reload and ordinary edits on both sides', () => {
        const sent = [];
        const edit = editTools.createUndoEdit(
            { ...diagram('original'), access: 'write' },
            { pushEdit: update => sent.push(update) }
        );
        changeText(edit, 'a', 'edited');
        const external = { ...diagram('external', 'b'), title: 'Added externally' };
        edit.replaceDiagram(diagram('edited'), external, []);
        assert.equal(sent.length, 1, 'reloading a disk snapshot must not request a save');
        changeText(edit, 'b', 'edited again');

        edit.undoEdit();
        assert.equal(edit.diagram.items.b.content, 'external');
        edit.undoEdit();
        assert.deepEqual(Object.keys(edit.diagram.items), ['a']);
        assert.equal(edit.diagram.items.a.content, 'edited');
        assert.equal(edit.diagram.title, undefined);
        assert.equal(edit.diagram.access, 'write');
        assert.equal(sent.at(-1).snapshot.items.a.content, 'edited');
        edit.undoEdit();
        assert.equal(edit.diagram.items.a.content, 'original');

        edit.redoEdit();
        assert.equal(edit.diagram.items.a.content, 'edited');
        edit.redoEdit();
        assert.equal(edit.diagram.items.b.content, 'external');
        assert.equal(edit.diagram.title, 'Added externally');
        assert.equal(sent.at(-1).snapshot.items.b.content, 'external');
        edit.redoEdit();
        assert.equal(edit.diagram.items.b.content, 'edited again');
        assert.equal(external.items.b.content, 'external', 'snapshots must not be changed by later edits');
    });

    it('discards the redo branch after editing the restored diagram', () => {
        const edit = editTools.createUndoEdit(diagram('original'), { pushEdit() {} });
        edit.replaceDiagram(diagram('original'), diagram('external', 'b'), []);
        edit.undoEdit();
        changeText(edit, 'a', 'new edit');
        assert.equal(edit.redoEdit(), undefined);
        assert.equal(edit.diagram.items.a.content, 'new edit');
    });
});

function editorHarness(getWebviewContent = async () => '') {
    const source = fs.readFileSync(path.join(__dirname, '../extension.js'), 'utf8');
    const messages = [];
    const warnings = [];
    let htmlAssignments = 0;
    const filename = 'test.drakon';
    const initialText = JSON.stringify({ type: 'drakon', items: {} });
    let text = initialText;
    let diskText = initialText;
    let onChange, onSave, onMessage, onFileChange, onDispose, answer;
    const uri = { toString: () => filename };
    const document = { uri, fileName: filename, isDirty: false, getText: () => text };
    const panel = {
        visible: true,
        active: true,
        webview: {
            asWebviewUri: () => uri,
            set html(value) {
                assert.equal(typeof onMessage, 'function');
                htmlAssignments++;
            },
            onDidReceiveMessage: handler => { onMessage = handler; },
            postMessage: async message => { messages.push(message); return true; }
        },
        onDidChangeViewState() {},
        onDidDispose: handler => { onDispose = handler; }
    };
    const subscriptions = { dispose() {} };
    const vscode = {
        RelativePattern: class {},
        Range: class {},
        WorkspaceEdit: class { replace(uri, range, replacement) { this.text = replacement; } },
        Uri: { joinPath: () => uri },
        ColorThemeKind: { Light: 1 },
        window: {
            activeColorTheme: { kind: 1 },
            showErrorMessage: message => assert.fail(message),
            showWarningMessage: (message, options, ...actions) => {
                warnings.push({ message, options, actions });
                return new Promise(resolve => {
                    answer = title => resolve(actions.find(action => action.title === title));
                });
            }
        },
        workspace: {
            fs: { readFile: async () => Buffer.from(diskText) },
            applyEdit: async edit => {
                text = edit.text;
                document.isDirty = text !== diskText;
                return true;
            },
            createFileSystemWatcher: () => ({
                onDidChange: callback => { onFileChange = callback; },
                onDidCreate() {},
                dispose() {}
            }),
            onDidChangeTextDocument: callback => { onChange = callback; return subscriptions; },
            onDidSaveTextDocument: callback => { onSave = callback; return subscriptions; }
        }
    };
    const sandbox = {
        vscode, path, TextDecoder, pendingNavigation: {},
        DEP: { activeWebviews: new Set(), updateQueue: new Map() },
        loadStoredCustomThemesIntoWebview() {},
        log() {}
    };
    const replaceStart = source.indexOf('async function replaceDiagramDocumentText(');
    const replaceEnd = source.indexOf('async function handleDiagramUpdate(', replaceStart);
    const start = source.indexOf('async function resolveCustomTextEditor(');
    const end = source.indexOf('async function saveToNewFile(', start);
    vm.runInNewContext(source.slice(replaceStart, replaceEnd) + source.slice(start, end), sandbox);
    const edits = [];
    const provider = {
        context: { globalState: { get: () => undefined } },
        getWebviewContent,
        handleDiagramUpdate: async (target, diagram) => { edits.push(diagram); return target; }
    };
    return {
        warnings, messages, edits, document,
        getDiskText: () => diskText,
        getHtmlAssignments: () => htmlAssignments,
        startOpening: () => sandbox.resolveCustomTextEditor.call(provider, document, panel),
        async open() {
            await sandbox.resolveCustomTextEditor.call(provider, document, panel);
            await onMessage({ command: 'editorReady' });
        },
        async change(content, ownSave = false) {
            text = JSON.stringify({ type: 'drakon', items: { a: { type: 'action', content } } });
            diskText = text;
            if (ownSave) {
                onSave(document);
            } else {
                onChange({ document, contentChanges: [{}] });
            }
            onFileChange(uri);
            await new Promise(resolve => setImmediate(resolve));
        },
        async reply(choice) {
            answer(choice);
            await new Promise(resolve => setImmediate(resolve));
        },
        edit: diagram => onMessage({ command: 'updateDiagram', diagram }),
        dispose: () => onDispose()
    };
}

describe('opening a diagram', () => {
    it('does not send HTML to a tab closed while the webview template is loading', async () => {
        let finishTemplate;
        const editor = editorHarness(() => new Promise(resolve => { finishTemplate = resolve; }));
        const opening = editor.startOpening();
        await new Promise(resolve => setImmediate(resolve));
        editor.dispose();
        finishTemplate('<html></html>');
        await opening;
        assert.equal(editor.getHtmlAssignments(), 0);
    });
});

describe('external diagram changes', () => {
    it('offers the disk version once and reloads only when confirmed', async () => {
        const editor = editorHarness();
        await editor.open();
        await editor.change('external');
        assert.equal(editor.warnings.length, 1);
        assert.equal(editor.warnings[0].options.modal, true);
        assert.equal(editor.warnings[0].actions.find(action => action.title === 'Оставить текущую').isCloseAffordance, true);
        assert.equal(editor.messages.some(message => message.command === 'reloadDiagram'), false);
        await editor.edit(diagram('stale'));
        assert.equal(editor.edits.length, 0);
        await editor.reply('Перечитать');
        const reload = editor.messages.find(message => message.command === 'reloadDiagram');
        assert.equal(reload.diagram.items.a.content, 'external');
        assert.equal(editor.messages.at(-1).pending, false);
        await editor.edit(diagram('restored by Undo'));
        assert.equal(editor.edits.length, 1);
        editor.dispose();
    });

    it('keeps the previous diagram as unsaved edits when the reload is declined', async () => {
        const editor = editorHarness();
        await editor.open();
        const previous = editor.document.getText();
        await editor.change('external');
        await editor.reply('Оставить текущую');
        assert.equal(editor.document.getText(), previous);
        assert.equal(editor.document.isDirty, true);
        assert.equal(JSON.parse(editor.getDiskText()).items.a.content, 'external');
        assert.equal(editor.messages.some(message => message.command === 'reloadDiagram'), false);
        assert.equal(editor.messages.at(-1).pending, false);
        editor.dispose();
    });

    it('skips the notification for a save from VS Code', async () => {
        const editor = editorHarness();
        await editor.open();
        await editor.change('saved', true);
        assert.equal(editor.warnings.length, 0);
        editor.dispose();
    });
});
