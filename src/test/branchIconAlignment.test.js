'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Exercise the real graph builder without needing a VS Code webview or canvas.
const widgetPath = path.join(__dirname, '../drakonwidget/libs/drakonwidget.js');
const exposed = ['createNode', 'nodeFromItem', 'linkNodeToChildren', 'layoutPrimitive',
    'layoutSilhouette', 'buildSkewers', 'positionLevels', 'getDown', 'getLeftHeight'];
const widgetSource = fs.readFileSync(widgetPath, 'utf8')
    .replace('unit.Callout = Callout;', exposed.map(name => `unit.${name} = ${name};`).join('\n') +
        '\nflowIcon = function () {};\nunit.Callout = Callout;')
    .replace(/var widget = drakon.DrakonCanvas\(\)[\s\S]*$/, 'return drakon;\n}');
const sandbox = {};
vm.runInNewContext(widgetSource, sandbox);
const layout = sandbox.createDrakonWidget();

function arrange(items, alignment, branches = ['1']) {
    const visuals = {
        nextId: 1, nodes: {}, edges: {}, skewers: {}, levels: {}, byType: {},
        itemsToNodes: {}, skewerLinks: [], levelLinks: [], tempEdges: [], blocks: [],
        branches, config: { metre: 20, branchIconAlignment: alignment }, images: {}
    };
    layout.createNode(visuals, undefined, 'header', 'Test', 'header');
    for (const [id, item] of Object.entries(items)) {
        layout.nodeFromItem(visuals, { ...item, id });
    }
    for (const branch of branches) {
        const context = { visuals, addresses: [] };
        layout.linkNodeToChildren(context, branch);
        visuals.nodes[branch].addresses = context.addresses;
    }
    if (branches.length > 1) layout.layoutSilhouette(visuals);
    else layout.layoutPrimitive(visuals);
    layout.buildSkewers(visuals);
    for (const node of Object.values(visuals.nodes)) {
        node.h = node.type === 'junction' || node.type === 'arrow-loop' ? 0 : 20;
    }
    layout.positionLevels(visuals);
    return visuals;
}

const question = {
    '1': { type: 'branch', one: '2', branchId: 0 },
    '2': { type: 'question', one: '3', two: '5', flag1: 1 },
    '3': { type: 'action', one: '4' },
    '4': { type: 'action', one: '6' },
    '5': { type: 'action', one: '6' },
    '6': { type: 'end' }
};

function assertSpacing(visuals) {
    for (const node of Object.values(visuals.nodes)) {
        if (!node.level) continue;
        assert.ok(Number.isFinite(node.level.coord), `finite position: ${node.id}`);
        if (!node.down) continue;
        const down = layout.getDown(node);
        const height = layout.getLeftHeight(node) || node.h;
        assert.ok(down.level.coord - node.level.coord >= height + down.h + 20,
            `vertical clearance: ${node.id} -> ${down.id}`);
    }
}

describe('branch icon alignment', () => {
    it('keeps bottom alignment as the default and moves a short question path up in top mode', () => {
        const original = JSON.stringify(question);
        const bottom = arrange(question, 'bottom');
        const defaultLayout = arrange(question, undefined);
        const top = arrange(question, 'top');
        const y = (v, id) => v.nodes[id].level.coord;
        assert.equal(y(defaultLayout, '5'), y(bottom, '5'));
        assert.equal(y(bottom, '5'), y(bottom, '4'));
        assert.equal(y(top, '5'), y(top, '3'));
        assert.equal(y(top, '6'), y(bottom, '6'));
        assertSpacing(top);
        assert.equal(JSON.stringify(question), original);
    });

    it('aligns the short path of a select at the top', () => {
        const items = {
            '1': { type: 'branch', branchId: 0, one: '2' },
            '2': { type: 'select', one: '3' },
            '3': { type: 'case', one: '5', two: '4' },
            '4': { type: 'case', one: '7' },
            '5': { type: 'action', one: '6' },
            '6': { type: 'action', one: '8' },
            '7': { type: 'action', one: '8' },
            '8': { type: 'end' }
        };
        const top = arrange(items, 'top');
        assert.equal(top.nodes['5'].level.coord, top.nodes['7'].level.coord);
        assertSpacing(top);
    });

    it('aligns parallel paths at their beginning', () => {
        const top = arrange({
            '1': { type: 'branch', branchId: 0, one: '2' },
            '2': { type: 'parbegin', one: '4', two: '3' },
            '3': { type: 'parbegin', one: '6' },
            '4': { type: 'action', one: '5' },
            '5': { type: 'action', one: '7' },
            '6': { type: 'action', one: '7' },
            '7': { type: 'parend', one: '8' },
            '8': { type: 'end' }
        }, 'top');
        assert.equal(top.nodes['4'].level.coord, top.nodes['6'].level.coord);
        assertSpacing(top);
    });

    it('keeps addresses at the bottom of the silhouette while actions move up', () => {
        const items = {
            '1': { type: 'branch', branchId: 0, one: '2' },
            '2': { type: 'question', one: '3', two: '4', flag1: 1 },
            '3': { type: 'action', one: '5' },
            '5': { type: 'action', one: '10' },
            '4': { type: 'action', one: '20' },
            '10': { type: 'branch', branchId: 1, one: '11' },
            '11': { type: 'action', one: '20' },
            '20': { type: 'branch', branchId: 2, one: '21' },
            '21': { type: 'end' }
        };
        const branches = ['1', '10', '20'];
        const bottom = arrange(items, 'bottom', branches);
        const top = arrange(items, 'top', branches);
        assert.ok(top.nodes['4'].level.coord < bottom.nodes['4'].level.coord);
        const addresses = Object.values(top.nodes).filter(node => node.type === 'address');
        assert.equal(addresses.length, 3);
        for (const address of addresses) {
            const floor = layout.getDown(address);
            assert.equal(address.level.coord, floor.level.coord - floor.h - address.h - 20);
            assert.equal(address.level.coord, bottom.nodes[address.id].level.coord);
        }
        assertSpacing(top);
    });

    it('preserves clearance across the existing diagram examples', () => {
        const examples = path.join(__dirname, '../drakongen/examples');
        let count = 0;
        for (const file of fs.readdirSync(examples).filter(file => file.endsWith('.drakon'))) {
            const diagram = JSON.parse(fs.readFileSync(path.join(examples, file), 'utf8'));
            if (diagram.type !== 'drakon' || !diagram.items) continue;
            const items = Object.fromEntries(Object.entries(diagram.items).filter(([, item]) =>
                ['branch', 'action', 'question', 'select', 'case', 'end', 'loopbegin', 'loopend',
                    'arrow-loop', 'insertion', 'input', 'output', 'simpleinput', 'simpleoutput',
                    'shelf', 'process', 'comment', 'parbegin', 'parend'].includes(item.type)));
            const branches = Object.keys(items).filter(id => items[id].type === 'branch')
                .sort((a, b) => items[a].branchId - items[b].branchId);
            if (!branches.length) continue;
            try {
                assertSpacing(arrange(items, 'top', branches));
            } catch (error) {
                error.message = `${file}: ${error.message}`;
                throw error;
            }
            count++;
        }
        assert.ok(count > 10, 'exercise a range of existing diagrams');
    });
});
