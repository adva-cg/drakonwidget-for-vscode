const os = require('os');
const vscode = require('vscode');
const path = require('path');
const drakongen = require(
    '../src/drakongen/src/index.js'
);
const { notationToPastePayload } = require('./notation');
const DRAKON_EDITOR_VIEW_TYPE = 'drakonEditor';
const DOCUMENT_IDS_KEY = 'documentCustomIds';
const pendingNavigation = {};
// --- Статические переменные ---

const DEP = {}
DEP.activeFilename = '';
DEP.isChangeView = false;
DEP.activeWebviews = new Set();
DEP.updateQueue = new Map();
DEP.customTheme = null;
DEP.outputContent = '';
DEP.outputChannel

// Created with Drakon Tech https://drakon.tech/



function DrakonEditorProvider(context) {
    this.context = context
    DEP.outputChannel = vscode.window.createOutputChannel(
        "Drakon Extension Logs"
    );
    log("DrakonEditorProvider initialized")
}

function activate(context) {
    var provider;
    provider = new DrakonEditorProvider(
        context
    )
    context.subscriptions.push(
        vscode.window.registerCustomEditorProvider(
            DRAKON_EDITOR_VIEW_TYPE,
            provider,
            {
                supportsMultipleEditorsPerDocument:
                false,
                webviewOptions: { retainContextWhenHidden: true }
            }
        )
    )
    exports.provider = provider
    registerCommands(context)
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('Drakonwidget.branchIconAlignment')) {
            DEP.activeWebviews.forEach(sendLayoutSettings);
        }
    }));
    updateThemeForAllPanels()
}

function deactivate() {
}

async function generateDrakon() {
    try {
        await generateDrakonTry()
    } catch (error) {
        vscode.window.showErrorMessage(
            'Error during DRAKON generation: '
            + (
                error && error.message ? error
                .message: error
            )
        )
    }
}

async function generateDrakonTry() {
    var document, editor, newUri, result, text;
    editor = vscode.window.activeTextEditor
    if (editor) {
        document = editor.document;
        text = document.getText()
        result = drakongen.astToDrakon(text)
        if ((result) && (result.content)) {
            newUri = vscode.Uri.file(
                path.join(
                    path.dirname(document.uri.fsPath),
                    result.fileName + '.drakon'
                )
            )
            await vscode.workspace.fs.writeFile(
                newUri,
                Buffer.from(result.content)
            )
            await vscode.commands.executeCommand(
                'vscode.openWith',
                newUri,
                DRAKON_EDITOR_VIEW_TYPE
            )
            vscode.window.showInformationMessage(
                'DRAKON diagram generated successfully: '
                + result.fileName + '.drakon'
            )
        } else {
            vscode.window.showErrorMessage(
                'Failed to generate DRAKON diagram.'
            )
        }
    } else {
        vscode.window.showErrorMessage(
            'No active text editor!'
        )
    }
}

async function generateOutput(generationType) {
    var errorMessage;
    try {
        await generateOutputTry(
            generationType
        )
    } catch (error) {
        errorMessage = error && error.message
        ? error.message: 'Неизвестная ошибка';
        vscode.window.showErrorMessage(
            'Ошибка генерации: ' + errorMessage
        );
        console.error('Ошибка:', error)
    }
}

function getBranchIconAlignment() {
    return vscode.workspace.getConfiguration('Drakonwidget')
        .get('branchIconAlignment', 'bottom') === 'top' ? 'top' : 'bottom';
}

function sendLayoutSettings(panel) {
    panel.webview.postMessage({
        command: 'setBranchIconAlignment',
        alignment: getBranchIconAlignment()
    });
}

async function toggleBranchIconAlignment() {
    const config = vscode.workspace.getConfiguration('Drakonwidget');
    const alignment = getBranchIconAlignment() === 'top' ? 'bottom' : 'top';
    const inspected = config.inspect('branchIconAlignment');
    const target = inspected && inspected.workspaceValue !== undefined
        ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
    await config.update('branchIconAlignment', alignment, target);
    vscode.window.showInformationMessage(
        'ДРАКОН: иконки на ветках ' + (alignment === 'top' ? 'сверху' : 'снизу')
    );
}

function toggleShowIds() {
    var message;
    message = {
        command: 'toggleShowIds'
    };
    DEP.activeWebviews.forEach(function (webview) {
        webview.webview.postMessage(message);
    });
}

async function generateOutputTry(generationType) {
    var command, config, diagramName, doc, drakonContent, fileContent, fileUri, lang, languageSetting, output;
    if (!DEP.activeFilename) {
        vscode.window.showErrorMessage(
            'Нет открытого файла!'
        );
    } else {
        fileUri = vscode.Uri.file(
            DEP.activeFilename
        );
        await DEP.updateQueue.get(fileUri.toString());
        const openDocument = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === fileUri.toString());
        if (openDocument) {
            drakonContent = openDocument.getText();
        } else {
            fileContent = await vscode.workspace.fs.readFile(fileUri);
            drakonContent = new TextDecoder().decode(fileContent);
        }
        diagramName = path.basename(
            DEP.activeFilename,
            '.drakon'
        );
        config = vscode.workspace.getConfiguration(
            'Drakonwidget'
        );
        languageSetting = config.get(
            'languageForPseudoCode',
            'russian'
        );
        lang = languageSetting === 'russian' ? 'ru':
        'en';
        if (generationType === 'pseudo') {
            output = drakongen.toPseudocode(
                drakonContent,
                diagramName,
                DEP.activeFilename,
                lang
            );
            command = 'Псевдокод'
        } else {
            output = drakongen.toTree(
                drakonContent,
                diagramName,
                DEP.activeFilename,
                lang
            );
            command = 'AST'
        }
        doc = await vscode.workspace.openTextDocument(
            {
                content: output,
                language: 'plaintext'
            }
        )
        await vscode.window.showTextDocument(
            doc,
            {
                preview: false,
                viewColumn: vscode.ViewColumn.Beside
            }
        )
        vscode.window.showInformationMessage(
            command + ' успешно сгенерирован'
        )
    }
}

function getCurrentDateTimeString() {
    var format, now;
    now = new Date();
    format = function (num) {
        return String(num).padStart(2, '0');
    };
    return [
        now.getFullYear(),
        format(now.getMonth() + 1),
        format(now.getDate()),
        '_',
        format(now.getHours()),
        format(now.getMinutes()),
        format(now.getSeconds())
    ].join('')
}

async function getDocumentId(doc, context) {
    var ids;
    ids = context.globalState.get(
        DOCUMENT_IDS_KEY
    ) || {}
    if (!ids[doc.uri.toString()]) {
        ids[doc.uri.toString()] = 'drakon-' + hashString(
            doc.uri.toString()
        )
        await context.globalState.update(
            DOCUMENT_IDS_KEY,
            ids
        )
    }
    return ids[doc.uri.toString()]
}

async function getWebviewContent(context, resourcesUri, theme, namespace) {
    var html, templatePath;
    log(
        "getWebviewContent called",
        {
            resourcesUri: resourcesUri.toString(),
            theme,
            namespace
        }
    )
    templatePath = vscode.Uri.joinPath(
        context.extensionUri,
        'templates',
        'editor.html'
    )
    html = (
        await vscode.workspace.fs.readFile(
            templatePath
        )
    ).toString();
    html = html.replace(
        /\${extPathUri}/g,
        resourcesUri.toString()
    );
    html = html.replace(
        /\${namespace}/g,
        namespace
    )
    html = html.replace('${branchIconAlignment}', JSON.stringify(getBranchIconAlignment()));
    log("getWebviewContent completed")
    return html
}

function getWorkspaceFolder() {
    if ((vscode.workspace.workspaceFolders) && (vscode.workspace.workspaceFolders.length
> 0)) {
        return vscode.workspace.workspaceFolders[
            0
        ].uri.fsPath
    } else {
        return os.homedir()
    }
}

async function replaceDiagramDocumentText(document, text) {
    if (text === document.getText()) {
        return;
    }
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
    if (!await vscode.workspace.applyEdit(edit)) {
        throw new Error('VS Code rejected the document edit');
    }
}

async function handleDiagramUpdate(document, diagram, webviewPanel) {
    const { name, id, ...content } = diagram;
    const currentName = path.basename(document.fileName, '.' + diagram.type);
    await replaceDiagramDocumentText(document, JSON.stringify(content, null, 2));

    if (currentName === name) {
        return document;
    }

    const newUri = vscode.Uri.joinPath(document.uri, '..', name + '.' + diagram.type);
    const rename = new vscode.WorkspaceEdit();
    rename.renameFile(document.uri, newUri);
    try {
        if (!await vscode.workspace.applyEdit(rename)) {
            throw new Error('VS Code rejected the file rename');
        }
    } catch (error) {
        webviewPanel.webview.postMessage({ command: 'revertFilename', filename: currentName });
        vscode.window.showErrorMessage('Could not rename diagram: ' + error.message);
        return document;
    }
    return vscode.workspace.openTextDocument(newUri);
}

function hasCustomTheme() {
    return DEP.customTheme !== null
}

function hashString(str) {
    var data, encoder, hash, i;
    encoder = new TextEncoder();
    data = encoder.encode(str);
    hash = 0;
    i = 0;
    while (true) {
        if (i < data.length) {
            hash = (hash * 31 + data[i]) % 0x100000000
            i++;
        } else {
            break;
        }
    }
    return Math.abs(hash).toString(36).slice(
        0,
        8
    )
}

function log(message, ...args) {
    var logMessage, timestamp;
    timestamp = new Date().toISOString()
    logMessage = `[${timestamp}] ${message} ${args.length > 0 ? JSON.stringify(args) : ''}`
    if (DEP.outputChannel) {
        DEP.outputChannel.appendLine(logMessage)
    }
    DEP.outputContent += logMessage + '\n'
    console.log(logMessage,  ... args)
}

async function newDiagram() {
    var defaultName, emptyDiagram, type, uri;
    type = await vscode.window.showQuickPick(
        ['drakon', 'graf', 'free'],
        {
            placeHolder: 'Выберите тип диаграммы'
        }
    )
    if (type) {
        defaultName = 'НоваяСхема_' + getCurrentDateTimeString();
        uri = await exports.provider.showSaveDialog(
            defaultName,
            type
        )
        if (uri) {
            emptyDiagram = {type: type, items: {}};
            await exports.provider.saveToNewFile(
                uri,
                emptyDiagram
            );
            await vscode.commands.executeCommand(
                'vscode.openWith',
                uri,
                DRAKON_EDITOR_VIEW_TYPE
            )
        }
    }
}

async function openFile() {
    var uris;
    uris = await vscode.window.showOpenDialog(
        {
            filters: {
                'Diagrams': [
                    'drakon',
                    'free',
                    'graf'
                ]
            }
        }
    );
    if (uris && uris[0]) {
        await vscode.commands.executeCommand(
            'vscode.openWith',
            uris[0],
            DRAKON_EDITOR_VIEW_TYPE
        );
    }
}

/**
 * Открывает в схеме окно ввода нотации — диалог показывает сам виджет.
 */
function insertFromNotation() {
    if (DEP.activeWebviews.size === 0) {
        vscode.window.showErrorMessage('Откройте схему .drakon');
        return;
    }
    DEP.activeWebviews.forEach(function (webviewPanel) {
        webviewPanel.webview.postMessage({
            command: 'notationInput'
        });
    });
}

/**
 * Разбирает текст нотации и отдаёт фрагмент обратно в вебвью схемы.
 */
function parseNotationForWebview(webviewPanel, text) {
    var converted, source;
    source = String(text || '');
    converted = notationToPastePayload(source);
    log("insertFromNotation: строк в тексте", source.split('\n').length);
    log("insertFromNotation: ошибки разбора", converted.errors);
    log("insertFromNotation: икон во фрагменте", converted.payload.items.length);
    if (converted.errors.length) {
        webviewPanel.webview.postMessage({
            command: 'notationError',
            errors: converted.errors
        });
        return;
    }
    if (!converted.payload.start) {
        webviewPanel.webview.postMessage({
            command: 'notationError',
            errors: ['в тексте нет ни одной иконы']
        });
        return;
    }
    webviewPanel.webview.postMessage({
        command: 'notationParsed',
        payload: converted.payload
    });
}

function registerCommands(context) {
    for (const command of ['goToIconById', 'findIconText']) {
        context.subscriptions.push(
            vscode.commands.registerCommand('drakon.' + command, () => {
                const panel = Array.from(DEP.activeWebviews).find(panel => panel.active);
                return panel?.webview.postMessage({ command });
            })
        );
    }
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.toggleBranchIconAlignment', toggleBranchIconAlignment)
    );
    // Existing commands
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.newDiagram', newDiagram)
    );
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.setLanguage', setLanguage)
    );
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.toggleShowIds', toggleShowIds)
    );
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.genPseudo', async () => { await generateOutput('pseudo'); })
    );
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.generateAST', async () => { await generateOutput('ast'); })
    );
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.generateDrakon', async () => { await generateDrakon(); })
    );
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.openFile', openFile)
    );
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.insertFromNotation', insertFromNotation)
    );
    // Theme commands (light/dark/reset)
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.theme.light', () => { setCustomTheme('drakon-light'); vscode.window.showInformationMessage('DRAKON: Light theme activated'); })
    );
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.theme.dark', () => { setCustomTheme('drakon-dark'); vscode.window.showInformationMessage('DRAKON: Dark theme activated'); })
    );
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.theme.reset', () => { setCustomTheme(null); vscode.window.showInformationMessage('DRAKON: Theme reset to VS Code default'); })
    );

    // Optional hidden command to clear manual override
    context.subscriptions.push(
        vscode.commands.registerCommand('drakon.resetThemeSync', async () => {
            await context.globalState.update('drakon.manualTheme', undefined);
            await updateThemeForAllPanels();
            vscode.window.showInformationMessage('DRAKON: Manual theme override cleared');
        })
    );
    // React to VS Code colour theme changes
    context.subscriptions.push(
        vscode.window.onDidChangeActiveColorTheme(async () => {
            const manual = context.globalState.get('drakon.manualTheme');
            const vsTheme = vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Light ? 'vscode-light' : 'vscode-dark';
            
            const isSyncMode = !manual || manual === 'vscode-light' || manual === 'vscode-dark';
            
            if (isSyncMode) {
                // Silently auto-switch theme
                DEP.customTheme = vsTheme;
                DEP.activeWebviews.forEach(webviewPanel => {
                    webviewPanel.webview.postMessage({
                        command: 'applyTheme',
                        themeClass: vsTheme,
                        isCustom: false
                    });
                });
            } else {
                // Prompt user to reset manual settings and apply the new theme
                const answer = await vscode.window.showInformationMessage(
                    `Цветовая тема VS Code изменилась. Сбросить ручные настройки и применить соответствующую тему ДРАКОН?`,
                    'Да', 'Нет'
                );
                if (answer === 'Да') {
                    await context.globalState.update('drakon.manualTheme', undefined);
                    DEP.customTheme = vsTheme;
                    DEP.activeWebviews.forEach(webviewPanel => {
                        webviewPanel.webview.postMessage({
                            command: 'applyTheme',
                            themeClass: vsTheme,
                            isCustom: false
                        });
                    });
                }
            }
        })
    );
}

// ---------- Helper constants ----------
const COMMON_COLOURS = [
    '#ffffff', '#000000', '#ff0000', '#00ff00', '#0000ff',
    '#ffea00', '#ff7f00', '#7f00ff', '#00ffff', '#ff00ff',
    '#1976d2', '#ffdead'
];



// Send applyTheme message to all active webviews
async function sendApplyTheme(name, data) {
    DEP.customTheme = name;
    DEP.activeWebviews.forEach(panel => {
        panel.webview.postMessage({ command: 'applyTheme', themeName: name, themeData: data });
    });
}

// Persist custom theme in VS Code globalState
async function persistCustomTheme(name, data) {
    const context = exports.provider ? exports.provider.context : null;
    if (!context) { return; }
    const stored = context.globalState.get('drakon.customThemes') || {};
    stored[name] = data;
    await context.globalState.update('drakon.customThemes', stored);
}

// Utility: get any active panel (first from the set)
function getAnyActivePanel() {
    for (const p of DEP.activeWebviews) { return p; }
    return null;
}

// Load stored custom themes into the WebView when a panel is created
function loadStoredCustomThemesIntoWebview(panel) {
    const context = exports.provider ? exports.provider.context : null;
    if (!context) { return; }
    const stored = context.globalState.get('drakon.customThemes') || {};
    panel.webview.postMessage({ command: 'loadCustomThemes', themes: stored });
}

// Modify resolveCustomTextEditor to call loadStoredCustomThemesIntoWebview after html is set
// (Will be inserted later in the file)


async function resolveCustomTextEditor(document, webviewPanel) {
    var currentTheme, resourcesUri;
    log(
        "resolveCustomTextEditor called",
        {
            documentUri: document.uri.toString()
        }
    )
    let updateDocument = document;
    let displayedText = document.getText();
    let diskText = displayedText;
    let externalText;
    let pendingDiagramEdit;
    let askingToReload = false;
    let editorReady = false;
    let disposed = false;
    let diskCheck = Promise.resolve();
    const updateKey = document.uri.toString();
    const filename = path.basename(document.fileName);
    const decode = new TextDecoder();
    const fileWatcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.joinPath(document.uri, '..'), '*'),
        false, false, true
    );

    function diagramFromText(text) {
        const diagram = text ? JSON.parse(text) : { type: 'drakon', items: {} };
        if (!diagram || typeof diagram !== 'object' || Array.isArray(diagram)) {
            throw new Error('В файле нет объекта схемы');
        }
        diagram.name = path.basename(document.fileName, path.extname(document.fileName));
        diagram.id = document.fileName;
        return diagram;
    }

    function setExternalText(text) {
        const pending = externalText !== undefined;
        externalText = text;
        if (pending !== (externalText !== undefined)) {
            webviewPanel.webview.postMessage({
                command: 'fileChangePending', pending: externalText !== undefined
            });
        }
    }

    async function offerReload() {
        if (disposed || !editorReady || !webviewPanel.active || askingToReload || externalText === undefined) {
            return;
        }
        askingToReload = true;
        const offeredText = externalText;
        const reload = { title: 'Перечитать' };
        try {
            const answer = await vscode.window.showWarningMessage(
                'Файл «' + filename + '» изменился. Перечитать схему?',
                {
                    modal: true,
                    detail: 'Можно оставить открытую схему и сохранить её позже через Ctrl+S.'
                },
                reload,
                { title: 'Оставить текущую', isCloseAffordance: true }
            );
            await DEP.updateQueue.get(updateKey);
            if (disposed || !webviewPanel.active || externalText === undefined) {
                return;
            }

            const shouldReload = answer?.title === reload.title;
            const incomingText = decode.decode(await vscode.workspace.fs.readFile(document.uri));
            if (shouldReload) {
                diagramFromText(incomingText);
            }
            if (disposed || !webviewPanel.active) {
                return;
            }
            const shouldRefreshBuffer = document.isDirty ? shouldReload : document.getText() !== incomingText;
            if (shouldRefreshBuffer) {
                const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
                if (!(input instanceof vscode.TabInputCustom) || input.uri.toString() !== updateKey) {
                    return;
                }
                await vscode.commands.executeCommand('workbench.action.files.revert');
                if (disposed || document.isDirty || document.getText() !== incomingText) {
                    throw new Error('VS Code не перечитал документ');
                }
            }

            if (shouldReload) {
                const text = document.getText();
                if (text !== displayedText || pendingDiagramEdit) {
                    const posted = await webviewPanel.webview.postMessage({
                        command: 'reloadDiagram', diagram: diagramFromText(text)
                    });
                    if (!posted) {
                        return;
                    }
                    displayedText = text;
                }
            } else if (pendingDiagramEdit) {
                updateDocument = await this.handleDiagramUpdate(document, pendingDiagramEdit, webviewPanel);
                displayedText = updateDocument.getText();
            } else {
                await replaceDiagramDocumentText(document, displayedText);
                displayedText = document.getText();
            }
            pendingDiagramEdit = undefined;
            diskText = incomingText;
            if (externalText === incomingText || externalText === offeredText) {
                setExternalText(undefined);
            }
        } catch (error) {
            vscode.window.showErrorMessage('Не удалось обработать изменение файла схемы: ' + error.message);
        } finally {
            askingToReload = false;
            if (externalText !== undefined && externalText !== offeredText) {
                void offerReload();
            }
        }
    }

    function checkDisk(uri) {
        if (uri.toString() !== updateKey || disposed) {
            return;
        }
        diskCheck = diskCheck.then(async () => {
            const text = decode.decode(await vscode.workspace.fs.readFile(uri));
            if (disposed || text === externalText) {
                return;
            }
            if (text === diskText || text === displayedText) {
                diskText = text;
                setExternalText(undefined);
                return;
            }
            setExternalText(text);
            void offerReload();
        }).catch(error => log('Unable to read changed diagram', error.message));
    }

    if (document.isDirty) {
        try {
            diskText = decode.decode(await vscode.workspace.fs.readFile(document.uri));
        } catch (error) {
            log('Unable to read saved diagram', error.message);
        }
    }
    const documentChanges = vscode.workspace.onDidChangeTextDocument(event => {
        if (event.document === document && !document.isDirty && event.contentChanges.length) {
            checkDisk(document.uri);
        }
    });
    const documentSaves = vscode.workspace.onDidSaveTextDocument(saved => {
        if (saved === document) {
            diskText = saved.getText();
            setExternalText(undefined);
        }
    });
    fileWatcher.onDidChange(checkDisk);
    fileWatcher.onDidCreate(checkDisk);
    DEP.activeFilename = document.fileName
    webviewPanel.webview.options = {
        enableScripts: true,
        localResourceRoots: [
            this.context.extensionUri
        ]
    }
    resourcesUri = webviewPanel.webview.asWebviewUri(
        vscode.Uri.joinPath(
            this.context.extensionUri,
            'src/drakonwidget'
        )
    )
    currentTheme = DEP.customTheme || (
        vscode.window.activeColorTheme.kind ===
        vscode.ColorThemeKind.Light ? 'vscode-light':
        'vscode-dark'
    )
    webviewPanel.webview.html = await this.getWebviewContent(
        this.context,
        resourcesUri,
        currentTheme,
        await getDocumentId(
            document,
            this.context
        )
    )
    loadStoredCustomThemesIntoWebview(webviewPanel)
    const manualTheme = this.context.globalState.get('drakon.manualTheme');
    if (manualTheme) {
        const customThemes = this.context.globalState.get('drakon.customThemes') || {};
        if (customThemes[manualTheme]) {
            webviewPanel.webview.postMessage({
                command: 'applyTheme',
                themeName: manualTheme,
                themeData: customThemes[manualTheme]
            });
        } else {
            webviewPanel.webview.postMessage({
                command: 'applyTheme',
                themeClass: manualTheme,
                isCustom: true
            });
        }
    } else {
        webviewPanel.webview.postMessage(
            {
                command: 'applyTheme',
                themeClass: currentTheme,
                isCustom: false
            }
        )
    }
    DEP.activeWebviews.add(webviewPanel)
    webviewPanel.documentUri = updateKey;
    webviewPanel.webview.onDidReceiveMessage(
        async (message) => {
            log(
                "Message received from webview",
                message
            );
            switch (message.command) {
                case 'insertFromNotation':
                    await insertFromNotation();
                    return;
                case 'notationParse':
                    parseNotationForWebview(webviewPanel, message.text);
                    return;
                case 'globalSearchText':
                    if (message.query === undefined) { return; }
                    log("Global search query received:", message.query);
                    (async () => {
                        const query = message.query.trim().toLowerCase();
                        if (!query) {
                            webviewPanel.webview.postMessage({
                                command: 'globalSearchResults',
                                results: []
                            });
                            return;
                        }
                        const uris = await vscode.workspace.findFiles('**/*.{drakon,graf,free}');
                        const matched = [];
                        for (const uri of uris) {
                            try {
                                const fileContent = await vscode.workspace.fs.readFile(uri);
                                const text = new TextDecoder().decode(fileContent);
                                const diagram = JSON.parse(text);
                                const items = diagram.items || {};
                                for (const [id, item] of Object.entries(items)) {
                                    if (item && item.content) {
                                        const contentStr = item.content.toString();
                                        if (contentStr.toLowerCase().indexOf(query) !== -1) {
                                            matched.push({
                                                uri: uri.toString(),
                                                relativePath: vscode.workspace.asRelativePath(uri),
                                                fileName: path.basename(uri.fsPath),
                                                id: id,
                                                type: item.type,
                                                content: contentStr
                                            });
                                        }
                                    }
                                }
                            } catch (e) {
                                log("Error parsing file during global search: " + uri.toString(), e.message);
                            }
                        }
                        webviewPanel.webview.postMessage({
                            command: 'globalSearchResults',
                            results: matched
                        });
                    })();
                    return;
                case 'openAndShowItem':
                    if (message.uri && message.itemId) {
                        log("Open and show item:", message.itemId, "in file:", message.uri);
                        const targetUri = vscode.Uri.parse(message.uri);
                        let panelFound = null;
                        for (const p of DEP.activeWebviews) {
                            if (p.documentUri === targetUri.toString()) {
                                panelFound = p;
                                break;
                            }
                        }
                        if (panelFound) {
                            panelFound.webview.postMessage({
                                command: 'showItem',
                                itemId: message.itemId
                            });
                        } else {
                            pendingNavigation[targetUri.toString()] = message.itemId;
                        }
                        await vscode.commands.executeCommand(
                            'vscode.openWith',
                            targetUri,
                            DRAKON_EDITOR_VIEW_TYPE
                        );
                    }
                    return;
                case 'log':
                    log("[WebView] " + message.message);
                    return;
                case 'exportImage':
                    if (message.dataUrl && message.fileName) {
                        log("Exporting diagram image to file:", message.fileName);
                        try {
                            const parentPath = document.uri.path.substring(0, document.uri.path.lastIndexOf('/'));
                            const docDir = document.uri.with({ path: parentPath });
                            const defaultUri = vscode.Uri.joinPath(docDir, message.fileName);
                                
                            const uri = await vscode.window.showSaveDialog({
                                defaultUri: defaultUri,
                                filters: { 'Images (*.png)': ['png'] },
                                title: 'Сохранить схему как изображение'
                            });
                            
                            if (uri) {
                                const base64Data = message.dataUrl.replace(/^data:image\/png;base64,/, "");
                                const buffer = Buffer.from(base64Data, 'base64');
                                await vscode.workspace.fs.writeFile(uri, buffer);
                                vscode.window.showInformationMessage(`Изображение успешно сохранено в: ${uri.fsPath}`);
                            }
                        } catch (err) {
                            vscode.window.showErrorMessage('Не удалось сохранить изображение: ' + err.message);
                        }
                    }
                    return;
                case 'exportSvg':
                    if (message.svgCode && message.fileName) {
                        log("Exporting diagram SVG to file:", message.fileName);
                        try {
                            const parentPath = document.uri.path.substring(0, document.uri.path.lastIndexOf('/'));
                            const docDir = document.uri.with({ path: parentPath });
                            const defaultUri = vscode.Uri.joinPath(docDir, message.fileName);
                                
                            const uri = await vscode.window.showSaveDialog({
                                defaultUri: defaultUri,
                                filters: { 'Vector Graphics (*.svg)': ['svg'] },
                                title: 'Сохранить схему как SVG'
                            });
                            
                            if (uri) {
                                const buffer = Buffer.from(message.svgCode, 'utf8');
                                await vscode.workspace.fs.writeFile(uri, buffer);
                                vscode.window.showInformationMessage(`Векторная схема успешно сохранена в: ${uri.fsPath}`);
                            }
                        } catch (err) {
                            vscode.window.showErrorMessage('Не удалось сохранить SVG: ' + err.message);
                        }
                    }
                    return;
                case 'copyToClipboard':
                    if (message.text) {
                        try {
                            await vscode.env.clipboard.writeText(message.text);
                            if (message.message) {
                                vscode.window.showInformationMessage(message.message);
                            }
                        } catch (err) {
                            vscode.window.showErrorMessage('Не удалось скопировать в буфер обмена: ' + err.message);
                        }
                    }
                    return;
                case 'changeTheme':
                    if (message.theme) {
                        log("Theme changed from webview combobox:", message.theme);
                        await this.context.globalState.update('drakon.manualTheme', message.theme);
                        DEP.customTheme = message.theme;
                        updateThemeForAllPanels();
                    }
                    return;
                case 'saveCustomTheme':
                    if (message.themeName && message.themeData) {
                        log("Saving custom theme from webview:", message.themeName);
                        await this.context.globalState.update('drakon.manualTheme', message.themeName);
                        
                        // Persist it in globalState
                        const stored = this.context.globalState.get('drakon.customThemes') || {};
                        stored[message.themeName] = message.themeData;
                        await this.context.globalState.update('drakon.customThemes', stored);
                        
                        vscode.window.showInformationMessage(`Цветовая схема "${message.themeName}" успешно сохранена.`);
                    }
                    return;
                case 'deleteCustomTheme':
                    if (message.themeName) {
                        log("Deleting custom theme:", message.themeName);
                        const stored = this.context.globalState.get('drakon.customThemes') || {};
                        delete stored[message.themeName];
                        await this.context.globalState.update('drakon.customThemes', stored);
                        
                        // Clear manual theme if it was the deleted one
                        const manualTheme = this.context.globalState.get('drakon.manualTheme');
                        if (manualTheme === message.themeName) {
                            await this.context.globalState.update('drakon.manualTheme', undefined);
                        }
                        if (DEP.customTheme === message.themeName) {
                            DEP.customTheme = null;
                        }
                        
                        vscode.window.showInformationMessage(`Цветовая схема "${message.themeName}" успешно удалена.`);
                        updateThemeForAllPanels();
                    }
                    return;
                case 'editorReady': {
                    try {
                        await webviewPanel.webview.postMessage({
                            command: 'loadDiagram',
                            diagram: diagramFromText(displayedText)
                        });
                        await webviewPanel.webview.postMessage({ command: 'restoreState' });
                        editorReady = true;
                        if (externalText !== undefined) {
                            webviewPanel.webview.postMessage({ command: 'fileChangePending', pending: true });
                            void offerReload();
                        }
                        const pendingItemId = pendingNavigation[updateKey];
                        if (pendingItemId) {
                            delete pendingNavigation[updateKey];
                            webviewPanel.webview.postMessage({ command: 'showItem', itemId: pendingItemId });
                        }
                    } catch (error) {
                        vscode.window.showErrorMessage('Не удалось открыть схему: ' + error.message);
                    }
                    return;
                }
                case 'updateDiagram': {
                    if (!message.diagram) {
                        return;
                    }
                    const previousUpdate = DEP.updateQueue.get(updateKey) || Promise.resolve();
                    const currentUpdate = previousUpdate.then(async () => {
                        await diskCheck;
                        if (externalText !== undefined ||
                            (!updateDocument.isDirty && updateDocument.getText() !== displayedText)) {
                            pendingDiagramEdit = message.diagram;
                            checkDisk(document.uri);
                            return;
                        }
                        updateDocument = await this.handleDiagramUpdate(
                            updateDocument, message.diagram, webviewPanel
                        );
                        displayedText = updateDocument.getText();
                        pendingDiagramEdit = undefined;
                    }).catch(error => {
                        log('updateDiagram error', error.message);
                        vscode.window.showErrorMessage('Could not apply diagram edits: ' + error.message);
                    });
                    DEP.updateQueue.set(updateKey, currentUpdate);
                    await currentUpdate;
                    if (DEP.updateQueue.get(updateKey) === currentUpdate) {
                        DEP.updateQueue.delete(updateKey);
                    }
                    return;
                }
                case 'checkReady':
                sendLayoutSettings(webviewPanel);
                webviewPanel
                .webview.postMessage(
                    {
                        command: 'ready',
                        ready: true
                    }
                );
                return ;
            }
        }
    )
    webviewPanel.onDidChangeViewState(() => {
        if (webviewPanel.visible) {
            sendLayoutSettings(webviewPanel);
            if (DEP.isChangeView) {
                webviewPanel.webview.postMessage({ command: 'checkClipboard' });
                DEP.isChangeView = false;
            }
            if (webviewPanel.active) {
                DEP.activeFilename = document.fileName;
                checkDisk(document.uri);
                void offerReload();
            }
        } else {
            DEP.isChangeView = true;
            if (DEP.activeFilename === document.fileName) {
                DEP.activeFilename = '';
            }
        }
    });
    webviewPanel.onDidDispose(() => {
        disposed = true;
        fileWatcher.dispose();
        documentChanges.dispose();
        documentSaves.dispose();
        DEP.activeWebviews.delete(webviewPanel);
    });
}

async function saveToNewFile(uri, diagram) {
    var data;
    log(
        "saveToNewFile called",
        {
            uri: uri.toString(),
            diagram: diagram
        }
    )
    try {
        data = JSON.stringify(
            diagram,
            null,
            2
        );
        await vscode.workspace.fs.writeFile(
            uri,
            Buffer.from(data)
        );
        log(
            "File saved successfully",
            uri.toString()
        );
    } catch (err) {
        log("Failed to save diagram", err);
        vscode.window.showErrorMessage(
            'Failed to save diagram: ' + err
        );
    }
}

async function setCustomTheme(theme) {
    DEP.customTheme = theme;
    if (exports.provider && exports.provider.context) {
        await exports.provider.context.globalState.update('drakon.manualTheme', theme || undefined);
    }
    updateThemeForAllPanels()
}

async function setLanguage() {
    var choice, config;
    config = vscode.workspace.getConfiguration(
        'Drakonwidget'
    );
    choice = await vscode.window.showQuickPick(
        ["english", "russian"],
        {placeHolder: "Select a language"}
    )
    if (choice) {
        await config.update(
            'languageForPseudoCode',
            choice,
            vscode.ConfigurationTarget.Global
        );
    }
}

async function showSaveDialog(defaultName, type) {
    var result, sanitizedName;
    log(
        "showSaveDialog called",
        {defaultName: defaultName}
    )
    sanitizedName = defaultName.replace(
        /[\\/:  *  ? "<>|]/g, '_')
    
    result = await vscode.window.showSaveDialog(
        {
            defaultUri: vscode.Uri.file(
                path.join(
                    getWorkspaceFolder(),
                    sanitizedName + '.' + type
                )
            ),
            filters: {'Diagrams': [type]},
            saveLabel: 'Save Diagram'
        }
    )
    log(
        "showSaveDialog result",
        result ? result.toString(): ''
    )
    return result
}

async function updateThemeForAllPanels() {
    let manualTheme = null;
    let customThemes = {};
    if (exports.provider && exports.provider.context) {
        manualTheme = exports.provider.context.globalState.get('drakon.manualTheme');
        customThemes = exports.provider.context.globalState.get('drakon.customThemes') || {};
    }
    const activeTheme = manualTheme || DEP.customTheme;
    DEP.activeWebviews.forEach(
        function (webviewPanel) {
            if (activeTheme) {
                if (customThemes[activeTheme]) {
                    webviewPanel.webview.postMessage({
                        command: 'applyTheme',
                        themeName: activeTheme,
                        themeData: customThemes[activeTheme]
                    });
                } else {
                    webviewPanel.webview.postMessage({
                        command: 'applyTheme',
                        themeClass: activeTheme,
                        isCustom: true
                    });
                }
            } else {
                const vsTheme = vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Light ? 'vscode-light' : 'vscode-dark';
                webviewPanel.webview.postMessage({
                    command: 'applyTheme',
                    themeClass: vsTheme,
                    isCustom: false
                });
            }
        }
    )
}

DrakonEditorProvider.prototype.getWebviewContent = getWebviewContent
DrakonEditorProvider.prototype.resolveCustomTextEditor = resolveCustomTextEditor
DrakonEditorProvider.prototype.handleDiagramUpdate = handleDiagramUpdate
DrakonEditorProvider.prototype.showSaveDialog = showSaveDialog
DrakonEditorProvider.prototype.saveToNewFile = saveToNewFile

module.exports.activate = activate;
module.exports.deactivate = deactivate;
