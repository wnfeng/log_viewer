#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function parseArgs(argv) {
    const args = {
        input: '',
        output: '',
        sep: ';',
        timeUnit: 'ns'
    };

    for (let i = 2; i < argv.length; i++) {
        const token = argv[i];
        const next = argv[i + 1];
        if (token === '--input' && next) {
            args.input = next;
            i++;
        } else if (token === '--output' && next) {
            args.output = next;
            i++;
        } else if (token === '--sep' && next) {
            args.sep = next;
            i++;
        } else if (token === '--time-unit' && next) {
            args.timeUnit = next;
            i++;
        } else if (token === '--help' || token === '-h') {
            printHelp(0);
        } else {
            printHelp(1, `Unknown or incomplete argument: ${token}`);
        }
    }

    if (!args.input || !args.output) {
        printHelp(1, 'Missing required arguments: --input and --output');
    }

    if (!['ns', 'raw'].includes(args.timeUnit)) {
        printHelp(1, `Unsupported --time-unit: ${args.timeUnit}`);
    }

    return args;
}

function printHelp(code, err) {
    if (err) {
        console.error(`Error: ${err}`);
    }
    console.log(`Usage:\n  node tools/export_transactions_csv.js --input <logfile> --output <csvfile> [--sep ';'] [--time-unit ns|raw]\n\nExample:\n  node tools/export_transactions_csv.js --input uvs_run_axi3_master_wr_rd_reorder_test.log --output transactions.csv`);
    process.exit(code);
}

function loadParserClasses(repoRoot) {
    const utilsPath = path.join(repoRoot, 'js', 'utils.js');
    const parserPath = path.join(repoRoot, 'js', 'parser.js');

    const code = [
        fs.readFileSync(utilsPath, 'utf8'),
        fs.readFileSync(parserPath, 'utf8'),
        'this.LogParser = LogParser;'
    ].join('\n');

    const context = { console };
    vm.createContext(context);
    vm.runInContext(code, context);

    return {
        LogParser: context.LogParser
    };
}

function parseLogTransactions(LogParser, logText) {
    const parser = new LogParser();
    parser.processChunk(logText, true);
    parser.finalize();
    return parser;
}

function buildTimeResolver(entries) {
    const exact = new Map();
    const timePoints = [];

    for (const e of entries) {
        if (e && e.lineNumber !== undefined && e.timestamp !== null && e.timestamp !== undefined) {
            exact.set(e.lineNumber, e.timestamp);
            timePoints.push([e.lineNumber, e.timestamp]);
        }
    }

    timePoints.sort((a, b) => a[0] - b[0]);

    function resolve(lineNumber) {
        if (exact.has(lineNumber)) {
            return exact.get(lineNumber);
        }

        let left = 0;
        let right = timePoints.length - 1;
        let ans = null;

        while (left <= right) {
            const mid = Math.floor((left + right) / 2);
            const [ln, ts] = timePoints[mid];
            if (ln <= lineNumber) {
                ans = ts;
                left = mid + 1;
            } else {
                right = mid - 1;
            }
        }

        return ans;
    }

    return resolve;
}

function csvEscape(value) {
    const s = value === null || value === undefined ? '' : String(value);
    if (/[",\n\r]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
}

function normalizeTxnType(txn) {
    return txn?.fields?.trans_type?.value || 'N/A';
}

function extractTxnId(txn) {
    const fields = txn?.fields || {};
    const firstFieldName = Object.keys(fields)[0];
    if (!firstFieldName) {
        return 'N/A';
    }

    const firstField = fields[firstFieldName] || {};
    const objectType = firstField.type ? String(firstField.type).trim() : '';
    const objectId = firstField.value ? String(firstField.value).trim() : '';

    if (!objectType || !objectId) {
        return 'N/A';
    }

    return `${objectType}-${objectId}`;
}

function formatTime(ts, timeUnit) {
    if (ts === null || ts === undefined) {
        return 'N/A';
    }
    if (timeUnit === 'raw') {
        return String(ts);
    }
    return String(ts);
}

function exportCsv(parser, options) {
    const resolveTime = buildTimeResolver(parser.entries || []);
    const transactions = parser.transactions || [];

    const allTypes = new Set();
    const grid = new Map();
    const rowOrder = new Set();

    for (const txn of transactions) {
        const type = normalizeTxnType(txn);
        allTypes.add(type);

        const ts = resolveTime(txn.startLine);
        const timeLabel = formatTime(ts, options.timeUnit);
        rowOrder.add(timeLabel);

        const id = extractTxnId(txn);
        const cellKey = `${timeLabel}\u0000${type}`;

        if (!grid.has(cellKey)) {
            grid.set(cellKey, {
                order: [],
                seen: new Set()
            });
        }

        const cell = grid.get(cellKey);
        if (!cell.seen.has(id)) {
            cell.seen.add(id);
            cell.order.push(id);
        }
    }

    const types = Array.from(allTypes).sort((a, b) => a.localeCompare(b));

    const times = Array.from(rowOrder).sort((a, b) => {
        if (a === 'N/A' && b === 'N/A') return 0;
        if (a === 'N/A') return 1;
        if (b === 'N/A') return -1;
        return Number(a) - Number(b);
    });

    const lines = [];
    lines.push(['time', ...types].map(csvEscape).join(','));

    for (const timeLabel of times) {
        const row = [timeLabel];
        for (const type of types) {
            const key = `${timeLabel}\u0000${type}`;
            if (!grid.has(key)) {
                row.push('');
                continue;
            }
            row.push(grid.get(key).order.join(options.sep));
        }
        lines.push(row.map(csvEscape).join(','));
    }

    return lines.join('\n') + '\n';
}

function main() {
    const args = parseArgs(process.argv);
    const repoRoot = process.cwd();

    const inputPath = path.resolve(repoRoot, args.input);
    const outputPath = path.resolve(repoRoot, args.output);

    if (!fs.existsSync(inputPath)) {
        console.error(`Input file not found: ${inputPath}`);
        process.exit(2);
    }

    const { LogParser } = loadParserClasses(repoRoot);
    const logText = fs.readFileSync(inputPath, 'utf8');
    const parser = parseLogTransactions(LogParser, logText);
    const csv = exportCsv(parser, {
        sep: args.sep,
        timeUnit: args.timeUnit
    });

    fs.writeFileSync(outputPath, csv, 'utf8');

    console.log(`Export complete: ${outputPath}`);
    console.log(`Transactions: ${parser.transactions.length}`);
    console.log(`Rows written: ${csv.trim().split('\n').length - 1}`);
}

main();
