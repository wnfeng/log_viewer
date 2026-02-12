/**
 * Log Parser for UVM Simulation Logs
 * Supports streaming parsing for large files
 */

/**
 * Log entry types
 */
const LogType = {
    UVM_INFO: 'UVM_INFO',
    UVM_WARNING: 'UVM_WARNING',
    UVM_ERROR: 'UVM_ERROR',
    UVM_FATAL: 'UVM_FATAL',
    PA_DEBUG: 'PA_DEBUG',
    PA_INFO: 'PA_INFO',
    PA_WARNING: 'PA_WARNING',
    PA_ERROR: 'PA_ERROR',
    SIM_INFO: 'SIM_INFO',
    SIM_WARNING: 'SIM_WARNING',
    SIM_ERROR: 'SIM_ERROR',
    TABLE_START: 'TABLE_START',
    TABLE_END: 'TABLE_END',
    TABLE_ROW: 'TABLE_ROW',
    UNKNOWN: 'UNKNOWN'
};

/**
 * Regular expressions for parsing
 */
const Patterns = {
    // UVM log patterns
    UVM_LOG: /^(UVM_INFO|UVM_WARNING|UVM_ERROR|UVM_FATAL)\s+(.+?)\((\d+)\)\s+@\s+([^:]+):\s+(\S+)\s+\[(.*?)\]\s*(.*)$/,
    UVM_LOG_NO_FILE: /^(UVM_INFO|UVM_WARNING|UVM_ERROR|UVM_FATAL)\s+@\s+([^:]+):\s+(\S+)\s+\[(.*?)\]\s*(.*)$/,
    
    // Protocol Analyzer patterns
    PA_LOG: /^@(\d+(?:\.\d+)?)(ns|us|ms|s)?\s+\[(PA:\w+::[^\]]+)\]:\s*(.*)$/,
    
    // Simulator patterns
    SIM_WARNING: /^(Warning-\d+):\s*(.*)$/,
    SIM_ERROR: /^(Error-\d+):\s*(.*)$/,
    
    // Table patterns
    TABLE_SEPARATOR: /^-{3,}$/,
    TABLE_HEADER: /^Name\s+Type/,
    TABLE_ROW: /^\s*(\S+)\s+(\S+)\s+(\S+)\s+(.*)$/,
    
    // Time pattern
    TIME: /@\s*([\d.]+)\s*(ns|us|ms|s)?/i,
    
    // Component pattern
    COMPONENT: /^(uvm_test_top(?:\.\w+)*)/,
    
    // Transaction patterns
    TXN_START: /^(rd_trans|wr_trans|axi_trans|cust_system_cfg|uvvip_axi_\w+_config)\s+/,
    TXN_FIELD: /^\s+(\w+)\s+(\S+)\s+(\S+)\s+(.*)$/
};

/**
 * Log entry class
 */
class LogEntry {
    constructor(data = {}) {
        this.lineNumber = data.lineNumber ?? 0;
        this.raw = data.raw ?? '';
        this.type = data.type ?? LogType.UNKNOWN;
        this.timestamp = data.timestamp ?? null;
        this.file = data.file ?? null;
        this.fileLine = data.fileLine ?? null;
        this.component = data.component ?? null;
        this.tag = data.tag ?? null;
        this.message = data.message ?? '';
        this.isMultiline = data.isMultiline ?? false;
        this.multilineRaw = data.multilineRaw ?? null;
        this.multilineLineCount = data.multilineLineCount ?? 0;
        this.multilineStartLine = data.multilineStartLine ?? null;
        this.multilineEndLine = data.multilineEndLine ?? null;
        this.blockId = data.blockId ?? null;
        this.transactionId = data.transactionId ?? null;
    }
}

/**
 * Transaction class for storing parsed transaction data
 */
class Transaction {
    constructor(data = {}) {
        this.id = data.id ?? null;
        this.type = data.type ?? null;
        this.name = data.name ?? null;
        this.startLine = data.startLine ?? 0;
        this.endLine = data.endLine ?? 0;
        this.timestamp = data.timestamp ?? null;
        this.component = data.component ?? null;
        this.fields = data.fields ?? {};
        this.rawLines = data.rawLines ?? [];
    }
    
    addField(name, type, size, value) {
        this.fields[name] = { type, size, value };
    }
    
    getField(name) {
        return this.fields[name];
    }
}

/**
 * Streaming log parser
 */
class LogParser extends EventEmitter {
    constructor(options = {}) {
        super();
        this.chunkSize = options.chunkSize || 1024 * 1024; // 1MB chunks
        this.entries = [];
        this.transactions = [];
        this.currentBlock = null;
        this.currentTransaction = null;
        this.lineNumber = 0;
        this.buffer = '';
        
        // Statistics
        this.stats = {
            totalLines: 0,
            infoCount: 0,
            warningCount: 0,
            errorCount: 0,
            fatalCount: 0,
            txnCount: 0
        };
    }
    
    /**
     * Parse a file using streaming
     */
    async parseFile(file) {
        this.reset();
        this.emit('start', { fileName: file.name, fileSize: file.size });
        
        const reader = file.stream().getReader();
        let processedBytes = 0;
        
        try {
            while (true) {
                const { done, value } = await reader.read();
                
                if (done) {
                    // Process remaining buffer
                    if (this.buffer) {
                        this.processChunk(this.buffer, true);
                    }
                    break;
                }
                
                // Decode chunk
                const chunk = new TextDecoder().decode(value);
                this.buffer += chunk;
                processedBytes += value.length;
                
                // Process complete lines
                const lastNewLine = this.buffer.lastIndexOf('\n');
                if (lastNewLine !== -1) {
                    const lines = this.buffer.substring(0, lastNewLine);
                    this.buffer = this.buffer.substring(lastNewLine + 1);
                    this.processChunk(lines, false);
                }
                
                // Emit progress
                const progress = (processedBytes / file.size) * 100;
                this.emit('progress', {
                    progress,
                    processedBytes,
                    totalBytes: file.size,
                    linesParsed: this.lineNumber
                });
            }
            
            this.finalize();
            console.log('Emitting complete event with entries:', this.entries.length);
            this.emit('complete', {
                entries: this.entries.length,
                transactions: this.transactions.length,
                stats: this.stats
            });
            
        } catch (error) {
            this.emit('error', error);
            throw error;
        }
        
        return {
            entries: this.entries,
            transactions: this.transactions,
            stats: this.stats
        };
    }
    
    /**
     * Process a chunk of text
     */
    processChunk(text, isFinal) {
        const lines = text.split('\n');
        
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            this.lineNumber++;
            
            // Check if we're in a table/transaction block
            if (this.currentBlock) {
                if (this.processBlockLine(line)) {
                    continue;
                }
            }
            
            // Try to parse as regular log entry
            const entry = this.parseLine(line);
            
            if (entry) {
                this.entries.push(entry);
                this.updateStats(entry.type);
                
                // Check if this starts a new block
                if (entry.isMultiline) {
                    this.startBlock(entry);
                }
            }
        }
    }
    
    /**
     * Parse a single line
     */
    parseLine(line) {
        if (!line.trim()) return null;
        
        // Try UVM log pattern
        let match = line.match(Patterns.UVM_LOG);
        if (match) {
            const [, level, filePath, fileLine, time, component, tag, message] = match;
            return new LogEntry({
                lineNumber: this.lineNumber,
                raw: line,
                type: level,
                timestamp: parseTime(`@ ${time}`),
                file: filePath,
                fileLine: parseInt(fileLine, 10),
                component: component,
                tag: tag,
                message: message.trim(),
                isMultiline: this.isMultilineStart(message)
            });
        }

        // UVM logs can omit file/line based on report server configuration
        match = line.match(Patterns.UVM_LOG_NO_FILE);
        if (match) {
            const [, level, time, component, tag, message] = match;
            return new LogEntry({
                lineNumber: this.lineNumber,
                raw: line,
                type: level,
                timestamp: parseTime(`@ ${time}`),
                component: component,
                tag: tag,
                message: message.trim(),
                isMultiline: this.isMultilineStart(message)
            });
        }
        
        // Try Protocol Analyzer pattern
        match = line.match(Patterns.PA_LOG);
        if (match) {
            const [, time, unit, paType, message] = match;
            const paLevel = paType.includes('DEBUG') ? LogType.PA_DEBUG :
                           paType.includes('INFO') ? LogType.PA_INFO :
                           paType.includes('WARNING') ? LogType.PA_WARNING :
                           paType.includes('ERROR') ? LogType.PA_ERROR : LogType.PA_INFO;
            
            return new LogEntry({
                lineNumber: this.lineNumber,
                raw: line,
                type: paLevel,
                timestamp: parseTime(`@ ${time}${unit || 'ns'}`),
                component: paType.split('::')[0],
                tag: paType,
                message: message.trim()
            });
        }
        
        // Try Simulator warning/error patterns
        match = line.match(Patterns.SIM_WARNING);
        if (match) {
            return new LogEntry({
                lineNumber: this.lineNumber,
                raw: line,
                type: LogType.SIM_WARNING,
                message: match[2] || match[1]
            });
        }
        
        match = line.match(Patterns.SIM_ERROR);
        if (match) {
            return new LogEntry({
                lineNumber: this.lineNumber,
                raw: line,
                type: LogType.SIM_ERROR,
                message: match[2] || match[1]
            });
        }
        
        // Table separator line by itself should not start a multiline block.
        // Multiline blocks are started by structured UVM messages (e.g. "... is:")
        // and then consume table lines until the closing separator.
        if (Patterns.TABLE_SEPARATOR.test(line)) {
            return new LogEntry({
                lineNumber: this.lineNumber,
                raw: line,
                type: LogType.TABLE_SEPARATOR,
                isMultiline: false
            });
        }
        
        // Unknown line type
        return new LogEntry({
            lineNumber: this.lineNumber,
            raw: line,
            type: LogType.UNKNOWN,
            message: line.trim()
        });
    }
    
    /**
     * Check if a message indicates start of multiline block
     */
    isMultilineStart(message) {
        // Check for common multiline indicators
        const indicators = [
            /is:\s*$/,           // "trans is:"
            /cfg is:\s*$/,       // "cfg is:"
            /topology:\s*$/,     // "UVM testbench topology:"
            /config.*:\s*$/,     // configuration dumps
        ];
        
        return indicators.some(pattern => pattern.test(message));
    }
    
    /**
     * Start a new block (table/transaction)
     */
    startBlock(entry) {
        this.currentBlock = {
            startLine: entry.lineNumber,
            type: null,
            name: null,
            lines: [entry.raw],
            fields: {},
            hasTableHeader: false,
            dataRowCount: 0
        };
    }
    
    /**
     * Process a line within a block
     * Returns true if line was consumed by block
     */
    processBlockLine(line) {
        if (!this.currentBlock) return false;

        // If a new normal log starts before table closing separator, close current
        // block defensively and let caller parse this line as a regular entry.
        if (Patterns.UVM_LOG.test(line) || Patterns.UVM_LOG_NO_FILE.test(line) || Patterns.PA_LOG.test(line)) {
            this.endBlock();
            return false;
        }
        
        this.currentBlock.lines.push(line);
        
        if (Patterns.TABLE_HEADER.test(line)) {
            this.currentBlock.hasTableHeader = true;
            return true;
        }
        
        // Try to parse as table row
        const rowMatch = line.match(Patterns.TABLE_ROW);
        if (rowMatch) {
            const [, name, type, size, value] = rowMatch;
            this.currentBlock.dataRowCount++;
            
            // Check if this is a transaction start
            if (!this.currentBlock.type && Patterns.TXN_START.test(name)) {
                this.currentBlock.type = 'TRANSACTION';
                this.currentBlock.name = name.trim();
            }
            
            // Store field
            this.currentBlock.fields[name.trim()] = {
                type: type,
                size: size,
                value: value.trim()
            };
        }

        // End table block only after seeing at least one parsed data row.
        // This avoids closing early on the header separator line.
        if (Patterns.TABLE_SEPARATOR.test(line) && this.currentBlock.dataRowCount > 0) {
            this.endBlock();
            return true;
        }
        
        return true;
    }
    
    /**
     * End current block and create transaction if applicable
     */
    endBlock() {
        if (!this.currentBlock) return;
        
        this.currentBlock.endLine = this.lineNumber;

        const blockStartLine = this.currentBlock.startLine;
        const blockEndLine = this.currentBlock.endLine;
        const blockRaw = this.currentBlock.lines.join('\n');
        const blockLineCount = this.currentBlock.lines.length;

        // Attach multiline payload to the parent log entry so UI can show
        // a compact summary row + full block in the detail panel.
        for (let i = this.entries.length - 1; i >= 0; i--) {
            const entry = this.entries[i];
            if (entry.lineNumber === blockStartLine) {
                entry.isMultiline = true;
                entry.multilineRaw = blockRaw;
                entry.multilineLineCount = blockLineCount;
                entry.multilineStartLine = blockStartLine;
                entry.multilineEndLine = blockEndLine;
                break;
            }
            if (entry.lineNumber < blockStartLine) {
                break;
            }
        }
        
        // Create transaction if this was a transaction block
        if (this.currentBlock.type === 'TRANSACTION' || 
            Object.keys(this.currentBlock.fields).length > 5) {
            
            const txn = new Transaction({
                id: `TXN_${this.transactions.length + 1}`,
                type: this.currentBlock.type || 'TABLE',
                name: this.currentBlock.name,
                startLine: this.currentBlock.startLine,
                endLine: this.currentBlock.endLine,
                fields: this.currentBlock.fields,
                rawLines: this.currentBlock.lines
            });
            
            this.transactions.push(txn);
            this.stats.txnCount++;
            
            // Update entries to reference this transaction
            for (let i = this.entries.length - 1; i >= 0; i--) {
                const entry = this.entries[i];
                if (entry.lineNumber >= this.currentBlock.startLine && 
                    entry.lineNumber <= this.currentBlock.endLine) {
                    entry.transactionId = txn.id;
                    entry.isMultiline = true;
                } else if (entry.lineNumber < this.currentBlock.startLine) {
                    break;
                }
            }
        }
        
        this.currentBlock = null;
    }
    
    /**
     * Update statistics
     */
    updateStats(type) {
        this.stats.totalLines = this.lineNumber;
        
        switch (type) {
            case LogType.UVM_INFO:
            case LogType.PA_INFO:
            case LogType.SIM_INFO:
                this.stats.infoCount++;
                break;
            case LogType.UVM_WARNING:
            case LogType.PA_WARNING:
            case LogType.SIM_WARNING:
                this.stats.warningCount++;
                break;
            case LogType.UVM_ERROR:
            case LogType.PA_ERROR:
            case LogType.SIM_ERROR:
                this.stats.errorCount++;
                break;
            case LogType.UVM_FATAL:
                this.stats.fatalCount++;
                break;
        }
    }
    
    /**
     * Finalize parsing
     */
    finalize() {
        // End any remaining block
        if (this.currentBlock) {
            this.endBlock();
        }
        
        this.emit('stats', this.stats);
    }
    
    /**
     * Reset parser state
     */
    reset() {
        this.entries = [];
        this.transactions = [];
        this.currentBlock = null;
        this.currentTransaction = null;
        this.lineNumber = 0;
        this.buffer = '';
        this.stats = {
            totalLines: 0,
            infoCount: 0,
            warningCount: 0,
            errorCount: 0,
            fatalCount: 0,
            txnCount: 0
        };
    }

    /**
     * Split expression by a logical operator while respecting quotes
     */
    splitExpression(expr, operatorChar, operatorWord) {
        const parts = [];
        let buffer = '';
        let quote = null;

        for (let i = 0; i < expr.length; i++) {
            const ch = expr[i];

            if ((ch === '"' || ch === '\'') && (!quote || quote === ch)) {
                quote = quote ? null : ch;
                buffer += ch;
                continue;
            }

            if (!quote && ch === operatorChar) {
                if (buffer.trim()) parts.push(buffer.trim());
                buffer = '';
                continue;
            }

            if (!quote && operatorWord) {
                const remain = expr.slice(i);
                const wordMatch = remain.match(new RegExp(`^\\s+${operatorWord}\\s+`, 'i'));
                if (wordMatch) {
                    if (buffer.trim()) parts.push(buffer.trim());
                    buffer = '';
                    i += wordMatch[0].length - 1;
                    continue;
                }
            }

            buffer += ch;
        }

        if (buffer.trim()) parts.push(buffer.trim());
        return parts;
    }

    /**
     * Build a matcher from user pattern.
     * Supports wildcard: * and ?
     */
    buildValueMatcher(rawValue) {
        const value = (rawValue || '').trim().replace(/^["']|["']$/g, '');
        if (!value) {
            return () => true;
        }

        const hasWildcard = value.includes('*') || value.includes('?');
        if (!hasWildcard) {
            const needle = value.toLowerCase();
            return (input) => (input || '').toLowerCase().includes(needle);
        }

        const escaped = value
            .replace(/[.+^${}()|[\]\\]/g, '\\$&')
            .replace(/\*/g, '.*')
            .replace(/\?/g, '.');
        const regex = new RegExp(`^${escaped}$`, 'i');
        return (input) => regex.test(input || '');
    }

    /**
     * Parse one condition. Examples:
     * FILE=*driver.sv
     * LINE=300
     * MSG=*trans*
     * ID=get_trans
     */
    parseCondition(token) {
        const trimmed = (token || '').trim();
        if (!trimmed) return null;

        const idx = trimmed.indexOf('=');
        if (idx === -1) {
            return {
                field: 'MSG',
                matcher: this.buildValueMatcher(trimmed)
            };
        }

        const field = trimmed.slice(0, idx).trim().toUpperCase();
        const value = trimmed.slice(idx + 1).trim();
        if (!value) return null;

        return {
            field,
            matcher: this.buildValueMatcher(value)
        };
    }

    getFieldText(entry, field) {
        const filePath = entry.file || '';
        const fileBase = filePath ? filePath.split(/[\\/]/).pop() || filePath : '';
        switch (field) {
            case 'FILE':
            case 'PATH':
                return `${filePath} ${fileBase}`.trim();
            case 'LINE':
                return entry.fileLine !== null && entry.fileLine !== undefined ? String(entry.fileLine) : '';
            case 'LNO':
            case 'LOG_LINE':
                return String(entry.lineNumber ?? '');
            case 'MSG':
            case 'MESSAGE':
                return entry.message || '';
            case 'ID':
            case 'TAG':
            case 'CODE':
                return entry.tag || '';
            case 'COMP':
            case 'COMPONENT':
                return entry.component || '';
            case 'LEVEL': {
                const t = entry.type || '';
                if (t.includes('FATAL')) return 'FATAL';
                if (t.includes('ERROR')) return 'ERROR';
                if (t.includes('WARNING')) return 'WARNING';
                if (t.includes('INFO') || t.includes('DEBUG')) return 'INFO';
                return t;
            }
            case 'RAW':
                return entry.raw || '';
            default:
                return entry.message || '';
        }
    }

    matchKeywordExpression(entry, expr) {
        const expression = (expr || '').trim();
        if (!expression) return true;

        const orGroups = this.splitExpression(expression, '|', 'OR');
        if (orGroups.length === 0) return true;

        return orGroups.some((group) => {
            const andTerms = this.splitExpression(group, '&', 'AND');
            if (andTerms.length === 0) return false;

            return andTerms.every((term) => {
                const cond = this.parseCondition(term);
                if (!cond) return true;
                const text = this.getFieldText(entry, cond.field);
                return cond.matcher(text);
            });
        });
    }
    
    /**
     * Get entries filtered by criteria
     */
    getFilteredEntries(filters = {}) {
        const filtered = this.entries.filter(entry => {
            // Filter by log level
            if (filters.levels && filters.levels.length > 0) {
                const levelMap = {
                    'INFO': [LogType.UVM_INFO, LogType.PA_INFO, LogType.SIM_INFO, LogType.PA_DEBUG],
                    'WARNING': [LogType.UVM_WARNING, LogType.PA_WARNING, LogType.SIM_WARNING],
                    'ERROR': [LogType.UVM_ERROR, LogType.PA_ERROR, LogType.SIM_ERROR],
                    'FATAL': [LogType.UVM_FATAL],
                    'UNKNOWN': [LogType.UNKNOWN, LogType.TABLE_SEPARATOR]
                };
                
                const allowedTypes = filters.levels.flatMap(l => levelMap[l] || []);
                if (!allowedTypes.includes(entry.type)) {
                    return false;
                }
            }
            
            // Filter by time range - only apply if time range is specified
            if (filters.timeFrom !== null && filters.timeTo !== null) {
                // Only apply time filter if entry has timestamp
                if (entry.timestamp === null) {
                    return false;
                }
                
                if (entry.timestamp < filters.timeFrom) {
                    return false;
                }
                
                if (entry.timestamp > filters.timeTo) {
                    return false;
                }
            }
            
            // Filter by components
            if (filters.components && filters.components.length > 0) {
                if (!entry.component) {
                    return false;
                }
                
                let matched = false;
                for (const component of filters.components) {
                    // Match exact path or sub-components
                    if (entry.component === component || 
                        entry.component.startsWith(component + '.')) {
                        matched = true;
                        break;
                    }
                }
                
                if (!matched) {
                    return false;
                }
            }
            
            // Filter by keyword expression
            // Supports: FILE=, LINE=, MSG=, ID=, COMP= with & (AND), | (OR)
            if (filters.keyword && filters.keyword.trim()) {
                if (!this.matchKeywordExpression(entry, filters.keyword)) {
                    return false;
                }
            }
            
            return true;
        });
        
        return filtered;
    }
    
    /**
     * Get transaction by ID
     */
    getTransaction(id) {
        return this.transactions.find(t => t.id === id);
    }
    
    /**
     * Search transactions by field value
     */
    searchTransactions(fieldName, value) {
        return this.transactions.filter(txn => {
            const field = txn.fields[fieldName];
            if (!field) return false;
            return field.value.toLowerCase().includes(value.toLowerCase());
        });
    }
    
    /**
     * Get unique components from entries
     */
    getUniqueComponents() {
        const components = new Set();
        
        for (const entry of this.entries) {
            if (entry.component) {
                components.add(entry.component);
            }
        }
        
        return Array.from(components).sort();
    }
    
    /**
     * Build component tree structure
     */
    buildComponentTree() {
        const components = this.getUniqueComponents();
        const tree = {};
        
        // Build tree structure
        for (const component of components) {
            const parts = component.split('.');
            let current = tree;
            
            for (let i = 0; i < parts.length; i++) {
                const part = parts[i];
                if (!current[part]) {
                    current[part] = {
                        name: part,
                        fullPath: parts.slice(0, i + 1).join('.'),
                        children: {},
                        level: i
                    };
                }
                current = current[part].children;
            }
        }
        
        return tree;
    }
    
    /**
     * Get component tree as flat structure with parent-child relationships
     */
    getComponentTree() {
        const tree = this.buildComponentTree();
        const result = [];
        
        function traverse(node, parentPath = '') {
            for (const [key, value] of Object.entries(node)) {
                result.push({
                    name: value.name,
                    fullPath: value.fullPath,
                    parentPath: parentPath,
                    level: value.level,
                    hasChildren: Object.keys(value.children).length > 0
                });
                
                if (value.children) {
                    traverse(value.children, value.fullPath);
                }
            }
        }
        
        traverse(tree);
        return result;
    }
}

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        LogType,
        LogEntry,
        Transaction,
        LogParser,
        Patterns
    };
}
