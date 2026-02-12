/**
 * UVM Log Viewer - Main Application
 */

// Global state
const AppState = {
    parser: null,
    currentFile: null,
    filteredEntries: [],
    currentFilters: {
        levels: ['INFO', 'WARNING', 'ERROR', 'FATAL'],
        timeFrom: null,
        timeTo: null,
        components: [],
        keyword: ''
    },
    virtualList: null,
    componentTree: null,
    selectedComponents: new Set(),
    expandedNodes: new Set(),
    messageWrap: false,
    selectedDetailEntry: null,
    detailSearchTerm: '',
    structuredCollapsed: new Set()
};

/**
 * Initialize application
 */
document.addEventListener('DOMContentLoaded', () => {
    initEventListeners();
    initVirtualList();
    initComponentTree();
    initColumnResizing();
});

/**
 * Initialize event listeners
 */
function initEventListeners() {
    // File input
    const fileInput = document.getElementById('logFileInput');
    fileInput.addEventListener('change', handleFileSelect);
    
    // Filter buttons
    document.getElementById('applyFilter').addEventListener('click', applyFilters);
    document.getElementById('resetFilter').addEventListener('click', resetFilters);
    
    // Keyword search
    const keywordInput = document.getElementById('keywordFilter');
    keywordInput.addEventListener('input', debounce(applyFilters, 300));
    
    // Modal close
    document.getElementById('closeModal').addEventListener('click', closeModal);
    document.getElementById('txnModal').addEventListener('click', (e) => {
        if (e.target.id === 'txnModal') closeModal();
    });

    // Message wrap/unwrap toggle
    const wrapToggleBtn = document.getElementById('toggleMessageWrap');
    if (wrapToggleBtn) {
        wrapToggleBtn.addEventListener('click', toggleMessageWrap);
        updateMessageWrapToggleLabel();
    }

    const detailSearchInput = document.getElementById('detailSearchInput');
    if (detailSearchInput) {
        detailSearchInput.addEventListener('input', (e) => {
            AppState.detailSearchTerm = e.target.value || '';
            renderDetailBody();
        });
    }

    const copyDetailBtn = document.getElementById('copyDetailBtn');
    if (copyDetailBtn) {
        copyDetailBtn.addEventListener('click', copyDetailContent);
    }

    const structuredContainer = document.getElementById('detailStructured');
    if (structuredContainer) {
        structuredContainer.addEventListener('click', (e) => {
            const toggle = e.target.closest('.struct-toggle');
            if (!toggle) return;
            const key = toggle.dataset.key;
            if (!key) return;
            if (AppState.structuredCollapsed.has(key)) {
                AppState.structuredCollapsed.delete(key);
            } else {
                AppState.structuredCollapsed.add(key);
            }
            renderDetailBody();
        });
    }
    
    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeModal();
    });
}

/**
 * Initialize virtual list
 */
function initVirtualList() {
    const container = document.getElementById('logList');
    
    // Clear container
    container.innerHTML = '';
    
    AppState.virtualList = new VirtualList(container, {
        itemHeight: getListItemHeight(),
        variableHeight: true,
        totalItems: 0,
        renderItem: (index) => {
            const entry = AppState.filteredEntries[index];
            if (!entry) return document.createElement('div');
            return createLogRow(entry);
        }
    });
}

/**
 * Handle file selection
 */
async function handleFileSelect(event) {
    const file = event.target.files[0];
    if (!file) return;
    
    AppState.currentFile = file;
    document.getElementById('fileName').textContent = file.name;
    clearLogDetail();
    
    // Show progress
    showProgress(true);
    updateProgress(0, '准备解析...');
    
    // Create parser
    AppState.parser = new LogParser();
    
    // Set up event listeners
    AppState.parser.on('progress', (data) => {
        updateProgress(data.progress, `已解析 ${formatNumber(data.linesParsed)} 行`);
    });
    
    AppState.parser.on('complete', (data) => {
        onParseComplete(data);
    });
    
    AppState.parser.on('error', (error) => {
        showError('解析错误: ' + error.message);
        showProgress(false);
    });
    
    // Start parsing
    try {
        await AppState.parser.parseFile(file);
    } catch (error) {
        showError('解析失败: ' + error.message);
        showProgress(false);
    }
}

/**
 * Handle parse completion
 */
function onParseComplete(data) {
    showProgress(false);
    showStats(true);
    updateStats(data.stats);
    
    // Ensure virtual list is initialized
    if (!AppState.virtualList) {
        initVirtualList();
    }
    
    // Render component tree
    renderComponentTree();
    
    // Initial filter
    applyFilters();
    
    showNotification(`解析完成: ${formatNumber(data.entries)} 条日志, ${formatNumber(data.transactions)} 个事务`);
}

/**
 * Apply filters
 */
function applyFilters() {
    if (!AppState.parser) return;
    
    // Get filter values
    const levels = [];
    if (document.getElementById('filterInfo').checked) levels.push('INFO');
    if (document.getElementById('filterWarning').checked) levels.push('WARNING');
    if (document.getElementById('filterError').checked) levels.push('ERROR');
    if (document.getElementById('filterFatal').checked) levels.push('FATAL');
    if (document.getElementById('filterUnknown').checked) levels.push('UNKNOWN');
    
    const timeFrom = document.getElementById('timeFrom').value;
    const timeTo = document.getElementById('timeTo').value;
    const keyword = document.getElementById('keywordFilter').value;
    
    AppState.currentFilters = {
        levels,
        timeFrom: timeFrom ? parseFloat(timeFrom) : null,
        timeTo: timeTo ? parseFloat(timeTo) : null,
        components: Array.from(AppState.selectedComponents),
        keyword
    };
    
    // Filter entries
    const filtered = AppState.parser.getFilteredEntries(AppState.currentFilters);
    AppState.filteredEntries = AppState.currentFilters.levels.includes('UNKNOWN')
        ? mergeUnknownEntries(filtered)
        : filtered;
    
    // Update virtual list
    const logList = document.getElementById('logList');
    if (logList) {
        // Clear existing items to avoid stale content
        while (logList.firstChild) {
            logList.removeChild(logList.firstChild);
        }
        
        // If no entries, show empty state
        if (AppState.filteredEntries.length === 0) {
            const emptyState = document.createElement('div');
            emptyState.className = 'empty-state';
            emptyState.textContent = '没有匹配的日志条目';
            logList.appendChild(emptyState);
            clearLogDetail();
        } else {
            // Create new virtual list with current data
            AppState.virtualList = new VirtualList(logList, {
                itemHeight: getListItemHeight(),
                variableHeight: true,
                totalItems: AppState.filteredEntries.length,
                renderItem: (index) => {
                    const entry = AppState.filteredEntries[index];
                    if (!entry) return document.createElement('div');
                    return createLogRow(entry);
                }
            });
        }
    }
    
    // Update UI
    updateFilterStats();
}

/**
 * Merge consecutive UNKNOWN/TABLE_SEPARATOR entries into a single block entry
 */
function mergeUnknownEntries(entries) {
    const merged = [];
    let i = 0;

    while (i < entries.length) {
        const current = entries[i];
        const isUnknownLike = current.type === LogType.UNKNOWN || current.type === LogType.TABLE_SEPARATOR;

        if (!isUnknownLike) {
            merged.push(current);
            i++;
            continue;
        }

        let j = i;
        const rawLines = [];
        while (j < entries.length) {
            const e = entries[j];
            const unknownLike = e.type === LogType.UNKNOWN || e.type === LogType.TABLE_SEPARATOR;
            if (!unknownLike) break;
            rawLines.push(e.raw || e.message || '');
            j++;
        }

        const count = j - i;
        if (count === 1) {
            merged.push(current);
        } else {
            const start = entries[i];
            const end = entries[j - 1];
            merged.push({
                ...start,
                type: LogType.UNKNOWN,
                tag: 'UNKNOWN_BLOCK',
                message: `[UNKNOWN BLOCK] ${count} lines (${start.lineNumber}-${end.lineNumber})`,
                raw: rawLines.join('\n'),
                isUnknownBlock: true,
                unknownStartLine: start.lineNumber,
                unknownEndLine: end.lineNumber,
                unknownCount: count
            });
        }

        i = j;
    }

    return merged;
}

/**
 * Reset filters
 */
function resetFilters() {
    document.getElementById('filterInfo').checked = true;
    document.getElementById('filterWarning').checked = true;
    document.getElementById('filterError').checked = true;
    document.getElementById('filterFatal').checked = true;
    document.getElementById('filterUnknown').checked = false;
    document.getElementById('timeFrom').value = '';
    document.getElementById('timeTo').value = '';
    document.getElementById('componentSearch').value = '';
    document.getElementById('keywordFilter').value = '';
    
    // Reset component tree
    resetComponentTree();
    
    clearLogDetail();
    applyFilters();
}

/**
 * Create log row element
 */
function createLogRow(entry) {
    const row = document.createElement('div');
    row.className = 'log-row';
    row.classList.add(AppState.messageWrap ? 'message-wrap' : 'message-nowrap');
    row.dataset.lineNumber = entry.lineNumber;
    
    if (entry.isMultiline) {
        row.classList.add('multiline');
    }
    
    // Determine CSS class for level
    let levelClass = '';
    switch (entry.type) {
        case LogType.UVM_INFO:
        case LogType.PA_INFO:
        case LogType.SIM_INFO:
            levelClass = 'log-info';
            break;
        case LogType.UVM_WARNING:
        case LogType.PA_WARNING:
        case LogType.SIM_WARNING:
            levelClass = 'log-warning';
            break;
        case LogType.UVM_ERROR:
        case LogType.PA_ERROR:
        case LogType.SIM_ERROR:
            levelClass = 'log-error';
            break;
        case LogType.UVM_FATAL:
            levelClass = 'log-fatal';
            break;
        case LogType.PA_DEBUG:
            levelClass = 'log-pa';
            break;
    }
    
    const filePath = entry.file || '';
    const fileName = filePath ? getBaseName(filePath) : '-';
    const fileLine = entry.fileLine ?? '-';
    const id = entry.tag || '-';
    const isMultilineBlock = entry.multilineLineCount > 1;
    const multilineHint = `[MULTILINE] ${entry.multilineLineCount - 1} lines (${entry.multilineStartLine}-${entry.multilineEndLine})`;
    const messageText = isMultilineBlock
        ? `${entry.message || '-'}\n${multilineHint}`
        : (entry.message || '-');
    const escapedMessageMain = escapeHtml(entry.message || '-');
    const escapedMultilineHint = escapeHtml(multilineHint);
    const messageHtml = isMultilineBlock
        ? `<span class="message-main">${escapedMessageMain}</span><span class="message-meta">${escapedMultilineHint}</span>`
        : escapeHtml(AppState.messageWrap ? messageText : truncateText(messageText, 100));

    row.innerHTML = `
        <span class="col-line">${entry.lineNumber}</span>
        <span class="col-time">${formatTime(entry.timestamp)}</span>
        <span class="col-level ${levelClass}">${entry.type.replace('UVM_', '').replace('PA_', 'PA-')}</span>
        <span class="col-file" title="${escapeHtml(filePath || '-')}">${escapeHtml(fileName)}</span>
        <span class="col-fileline">${fileLine}</span>
        <span class="col-component" title="${escapeHtml(entry.component || '-')}">${escapeHtml(truncateText(entry.component || '-', 30))}</span>
        <span class="col-id" title="${escapeHtml(id)}">${escapeHtml(truncateText(id, 28))}</span>
        <span class="col-message" title="${escapeHtml(messageText)}">${messageHtml}</span>
    `;
    
    // Click handler
    row.addEventListener('click', () => {
        selectRow(row, entry);
        if (entry.transactionId) {
            showTransactionDetail(entry.transactionId);
        }
    });
    
    return row;
}

/**
 * Get list item height based on message wrap mode
 */
function getListItemHeight() {
    return AppState.messageWrap ? 72 : 40;
}

/**
 * Toggle message wrapping mode
 */
function toggleMessageWrap() {
    AppState.messageWrap = !AppState.messageWrap;
    updateMessageWrapToggleLabel();

    if (!AppState.parser) return;
    applyFilters();
}

/**
 * Update message wrap toggle button label
 */
function updateMessageWrapToggleLabel() {
    const btn = document.getElementById('toggleMessageWrap');
    if (!btn) return;
    btn.textContent = `消息换行: ${AppState.messageWrap ? '开' : '关'}`;
}

/**
 * Select a row
 */
function selectRow(row, entry = null) {
    // Deselect previous
    document.querySelectorAll('.log-row.selected').forEach(r => r.classList.remove('selected'));
    
    // Select new
    row.classList.add('selected');

    if (entry) {
        updateLogDetail(entry);
    }
}

/**
 * Show transaction detail modal
 */
function showTransactionDetail(txnId) {
    const txn = AppState.parser.getTransaction(txnId);
    if (!txn) return;
    
    const modal = document.getElementById('txnModal');
    const title = document.getElementById('txnTitle');
    const body = document.getElementById('txnBody');
    
    title.textContent = `${txn.name || txn.type} (${txn.id})`;
    
    // Build detail HTML
    let html = `
        <div class="txn-section">
            <h3>基本信息</h3>
            <div class="txn-field">
                <span class="txn-field-name">类型:</span>
                <span class="txn-field-value">${txn.type}</span>
            </div>
            <div class="txn-field">
                <span class="txn-field-name">名称:</span>
                <span class="txn-field-value">${txn.name || '-'}</span>
            </div>
            <div class="txn-field">
                <span class="txn-field-name">行号范围:</span>
                <span class="txn-field-value">${txn.startLine} - ${txn.endLine}</span>
            </div>
        </div>
    `;
    
    // Add fields
    if (Object.keys(txn.fields).length > 0) {
        html += `
            <div class="txn-section">
                <h3>字段 (${Object.keys(txn.fields).length})</h3>
        `;
        
        for (const [name, field] of Object.entries(txn.fields)) {
            html += `
                <div class="txn-field">
                    <span class="txn-field-name">${name}:</span>
                    <span class="txn-field-value" title="Type: ${field.type}, Size: ${field.size}">${escapeHtml(truncateText(field.value, 100))}</span>
                </div>
            `;
        }
        
        html += '</div>';
    }
    
    // Add raw content section
    html += `
        <div class="txn-section">
            <h3>原始内容</h3>
            <pre style="background: #f5f5f5; padding: 10px; overflow-x: auto; font-size: 12px;">${escapeHtml(txn.rawLines.slice(0, 50).join('\n'))}${txn.rawLines.length > 50 ? '\n... (' + (txn.rawLines.length - 50) + ' more lines)' : ''}</pre>
        </div>
    `;
    
    body.innerHTML = html;
    modal.classList.remove('hidden');
}

/**
 * Close modal
 */
function closeModal() {
    document.getElementById('txnModal').classList.add('hidden');
}

/**
 * Show/hide progress bar
 */
function showProgress(show) {
    const container = document.getElementById('progressContainer');
    if (show) {
        container.classList.remove('hidden');
    } else {
        container.classList.add('hidden');
    }
}

/**
 * Update progress bar
 */
function updateProgress(percent, detail) {
    const fill = document.getElementById('progressFill');
    const text = document.getElementById('progressText');
    const detailEl = document.getElementById('progressDetail');
    
    fill.style.width = percent + '%';
    text.textContent = Math.round(percent) + '%';
    detailEl.textContent = detail;
}

/**
 * Show/hide stats
 */
function showStats(show) {
    const container = document.getElementById('statsContainer');
    if (show) {
        container.classList.remove('hidden');
    } else {
        container.classList.add('hidden');
    }
}

/**
 * Update stats display
 */
function updateStats(stats) {
    document.getElementById('totalLines').textContent = formatNumber(stats.totalLines);
    document.getElementById('infoCount').textContent = formatNumber(stats.infoCount);
    document.getElementById('warningCount').textContent = formatNumber(stats.warningCount);
    document.getElementById('errorCount').textContent = formatNumber(stats.errorCount);
    document.getElementById('txnCount').textContent = formatNumber(stats.txnCount);
}

/**
 * Update filter stats
 */
function updateFilterStats() {
    const count = AppState.filteredEntries.length;
    const total = AppState.parser ? AppState.parser.entries.length : 0;
    
    // Could add a filter stats display here
    console.log(`Filtered: ${count} / ${total}`);

    if (count === 0) {
        clearLogDetail();
    }
}

/**
 * Show error message
 */
function showError(message) {
    alert('错误: ' + message);
}

/**
 * Show notification
 */
function showNotification(message) {
    // Simple notification - could be enhanced
    console.log(message);
}

/**
 * Truncate text
 */
function truncateText(text, maxLength) {
    if (!text) return '';
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength) + '...';
}

/**
 * Get file basename from a path
 */
function getBaseName(path) {
    if (!path) return '-';
    const normalized = path.replace(/\\/g, '/');
    const parts = normalized.split('/');
    return parts[parts.length - 1] || path;
}

/**
 * Jump to line number
 */
function jumpToLine(lineNumber) {
    if (!AppState.virtualList) return;
    
    // Find index in filtered entries
    const index = AppState.filteredEntries.findIndex(e => {
        if (e.lineNumber === lineNumber) return true;
        if (e.isUnknownBlock) {
            return lineNumber >= e.unknownStartLine && lineNumber <= e.unknownEndLine;
        }
        if (e.multilineLineCount > 1) {
            return lineNumber >= e.multilineStartLine && lineNumber <= e.multilineEndLine;
        }
        return false;
    });
    if (index !== -1) {
        AppState.virtualList.scrollToIndex(index);
        
        // Highlight the row
        setTimeout(() => {
            const entry = AppState.filteredEntries.find(e => {
                if (e.lineNumber === lineNumber) return true;
                if (e.isUnknownBlock) {
                    return lineNumber >= e.unknownStartLine && lineNumber <= e.unknownEndLine;
                }
                if (e.multilineLineCount > 1) {
                    return lineNumber >= e.multilineStartLine && lineNumber <= e.multilineEndLine;
                }
                return false;
            });
            if (!entry) return;
            const row = document.querySelector(`.log-row[data-line-number="${entry.lineNumber}"]`);
            if (!row) return;
            selectRow(row, entry || null);
        }, 100);
    }
}

/**
 * Update log detail panel with full, untruncated content
 */
function updateLogDetail(entry) {
    const detail = document.getElementById('logDetail');
    const placeholder = document.getElementById('detailPlaceholder');
    const meta = document.getElementById('logDetailMeta');
    const body = document.getElementById('logDetailBody');
    if (!detail || !meta || !body) return;

    AppState.selectedDetailEntry = entry;
    AppState.structuredCollapsed.clear();
    const source = entry.file ? `${entry.file}:${entry.fileLine ?? '-'}` : '-';
    const component = entry.component || '-';
    const tag = entry.tag || '-';
    const time = formatTime(entry.timestamp);
    const lineInfo = entry.isUnknownBlock
        ? `${entry.unknownStartLine}-${entry.unknownEndLine} (${entry.unknownCount} lines)`
        : (entry.multilineLineCount > 1
            ? `${entry.multilineStartLine}-${entry.multilineEndLine} (${entry.multilineLineCount} lines)`
            : `${entry.lineNumber}`);

    meta.innerHTML = `
        <strong>行号</strong>: ${lineInfo} |
        <strong>时间</strong>: ${escapeHtml(time)} |
        <strong>级别</strong>: ${escapeHtml(entry.type)} |
        <strong>组件</strong>: ${escapeHtml(component)} |
        <strong>标签</strong>: ${escapeHtml(tag)} |
        <strong>来源</strong>: ${escapeHtml(source)}
    `;

    renderDetailBody();
    if (placeholder) {
        placeholder.classList.add('hidden');
    }
    detail.classList.remove('hidden');
}

/**
 * Render detail content with optional in-panel search highlighting
 */
function renderDetailBody() {
    const body = document.getElementById('logDetailBody');
    const structured = document.getElementById('detailStructured');
    const entry = AppState.selectedDetailEntry;
    if (!body || !structured || !entry) return;

    const content = getDetailContent(entry);
    const keyword = (AppState.detailSearchTerm || '').trim();
    renderStructuredDetail(structured, content, keyword);

    if (!keyword) {
        body.textContent = content;
        return;
    }

    body.innerHTML = highlightText(content, keyword);
}

/**
 * Build detail content text by entry type
 */
function getDetailContent(entry) {
    if (entry.isUnknownBlock) {
        return entry.raw || entry.message || '-';
    }
    if (entry.multilineLineCount > 1) {
        return entry.multilineRaw || entry.raw || entry.message || '-';
    }
    return `message:\n${entry.message || '-'}\n\nraw:\n${entry.raw || '-'}`;
}

/**
 * Render structured object table for multiline/class-object content
 */
function renderStructuredDetail(container, content, keyword) {
    const rows = parseStructuredRows(content);
    if (rows.length === 0) {
        container.innerHTML = '<div class="detail-empty">无结构化字段</div>';
        return;
    }

    const tree = buildStructuredTree(rows);
    const normalizedKeyword = (keyword || '').trim().toLowerCase();
    const renderTree = normalizedKeyword ? filterStructuredTree(tree, normalizedKeyword) : tree;
    if (renderTree.length === 0) {
        container.innerHTML = '<div class="detail-empty">结构化字段中无匹配项</div>';
        return;
    }

    const treeRows = renderStructuredNodes(renderTree, 0, keyword, normalizedKeyword.length > 0);

    container.innerHTML = `
        <div class="detail-structured-header">
            <span>Name</span>
            <span>Type</span>
            <span>Size</span>
            <span>Value</span>
        </div>
        <div class="detail-structured-tree">${treeRows}</div>
    `;
}

function buildStructuredTree(rows) {
    const root = [];
    const stack = [{ indent: -1, children: root }];

    rows.forEach((row, index) => {
        const node = {
            ...row,
            key: `${index}:${row.indent}:${row.name}`,
            children: []
        };
        while (stack.length > 1 && row.indent <= stack[stack.length - 1].indent) {
            stack.pop();
        }
        stack[stack.length - 1].children.push(node);
        stack.push(node);
    });

    return root;
}

function filterStructuredTree(nodes, keyword) {
    const result = [];
    for (const node of nodes) {
        const text = `${node.name} ${node.type} ${node.size} ${node.value}`.toLowerCase();
        const children = filterStructuredTree(node.children, keyword);
        if (text.includes(keyword) || children.length > 0) {
            result.push({ ...node, children });
        }
    }
    return result;
}

function renderStructuredNodes(nodes, depth, keyword, forceExpand) {
    return nodes.map((node) => {
        const hasChildren = node.children.length > 0;
        const collapsed = !forceExpand && hasChildren && AppState.structuredCollapsed.has(node.key);
        const childrenHtml = hasChildren && !collapsed
            ? renderStructuredNodes(node.children, depth + 1, keyword, forceExpand)
            : '';

        return `
            <div class="struct-node">
                <div class="struct-row depth-${Math.min(8, depth)}">
                    <span class="struct-col struct-name">
                        ${hasChildren
                            ? `<button class="struct-toggle" data-key="${escapeHtml(node.key)}">${collapsed ? '▶' : '▼'}</button>`
                            : '<span class="struct-toggle-placeholder"></span>'}
                        <span>${highlightText(node.name, keyword)}</span>
                    </span>
                    <span class="struct-col">${highlightText(node.type, keyword)}</span>
                    <span class="struct-col">${highlightText(node.size, keyword)}</span>
                    <span class="struct-col">${highlightText(node.value, keyword)}</span>
                </div>
                ${childrenHtml}
            </div>
        `;
    }).join('');
}

/**
 * Parse class-object style table rows from raw multiline text
 */
function parseStructuredRows(content) {
    const rows = [];
    const lines = (content || '').split('\n');
    let inTable = false;

    for (const line of lines) {
        if (!inTable && /\bName\b\s+\bType\b\s+\bSize\b\s+\bValue\b/i.test(line)) {
            inTable = true;
            continue;
        }
        if (!inTable) continue;
        if (!line.trim() || /^-+\s*$/.test(line.trim())) continue;

        const leadingSpaces = (line.match(/^(\s*)/) || ['', ''])[1].length;
        const cols = line.trim().split(/\s{2,}/);
        if (cols.length < 4) continue;

        const [name, type, size, ...valueParts] = cols;
        rows.push({
            indent: Math.floor(leadingSpaces / 2),
            name: name || '',
            type: type || '',
            size: size || '',
            value: valueParts.join('  ') || ''
        });
    }

    return rows;
}

/**
 * Escape user keyword for regex search
 */
function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Highlight keyword in plain text and return safe HTML
 */
function highlightText(text, keyword) {
    const source = text ?? '';
    if (!keyword || !keyword.trim()) {
        return escapeHtml(source);
    }

    const pattern = new RegExp(escapeRegExp(keyword.trim()), 'gi');
    return escapeHtml(source).replace(pattern, (m) => `<mark class="detail-highlight">${m}</mark>`);
}

/**
 * Copy current detail content to clipboard
 */
async function copyDetailContent() {
    const entry = AppState.selectedDetailEntry;
    if (!entry) return;
    const content = getDetailContent(entry);

    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(content);
        } else {
            const textArea = document.createElement('textarea');
            textArea.value = content;
            document.body.appendChild(textArea);
            textArea.select();
            document.execCommand('copy');
            document.body.removeChild(textArea);
        }
        showNotification('详情已复制到剪贴板');
    } catch (error) {
        showError('复制失败: ' + error.message);
    }
}

/**
 * Clear log detail panel
 */
function clearLogDetail() {
    const detail = document.getElementById('logDetail');
    const placeholder = document.getElementById('detailPlaceholder');
    const meta = document.getElementById('logDetailMeta');
    const body = document.getElementById('logDetailBody');
    const structured = document.getElementById('detailStructured');
    if (!detail || !meta || !body || !structured) return;

    meta.textContent = '';
    body.textContent = '';
    structured.innerHTML = '<div class="detail-empty">无结构化字段</div>';
    AppState.selectedDetailEntry = null;
    AppState.detailSearchTerm = '';
    AppState.structuredCollapsed.clear();
    const detailSearchInput = document.getElementById('detailSearchInput');
    if (detailSearchInput) {
        detailSearchInput.value = '';
    }
    detail.classList.add('hidden');
    if (placeholder) {
        placeholder.classList.remove('hidden');
    }
}

/**
 * Search in transactions
 */
function searchInTransactions(fieldName, value) {
    if (!AppState.parser) return [];
    return AppState.parser.searchTransactions(fieldName, value);
}

/**
 * Initialize component tree
 */
function initComponentTree() {
    const treeContainer = document.getElementById('componentTree');
    const searchInput = document.getElementById('componentSearch');
    
    // Clear container
    treeContainer.innerHTML = '<div class="tree-loading">请选择日志文件</div>';
    
    // Add search listener
    searchInput.addEventListener('input', handleComponentSearch);
}

/**
 * Render component tree
 */
function renderComponentTree() {
    if (!AppState.parser) {
        return;
    }
    
    const treeContainer = document.getElementById('componentTree');
    if (!treeContainer) {
        return;
    }
    
    try {
        const tree = AppState.parser.buildComponentTree();
        
        if (Object.keys(tree).length === 0) {
            treeContainer.innerHTML = '<div class="tree-loading">没有找到组件</div>';
            return;
        }
        
        treeContainer.innerHTML = '';
        
        // Render tree
        function renderNode(node, level = 0, parentElement = null) {
            for (const [key, value] of Object.entries(node)) {
                const nodeElement = document.createElement('div');
                nodeElement.className = `tree-node level-${level}`;
                
                if (AppState.expandedNodes.has(value.fullPath)) {
                    nodeElement.classList.remove('collapsed');
                } else {
                    nodeElement.classList.add('collapsed');
                }
                
                const hasChildren = Object.keys(value.children).length > 0;
                
                nodeElement.innerHTML = `
                    <div class="tree-toggle ${hasChildren ? 'has-children' : ''}"></div>
                    <input type="checkbox" class="tree-checkbox" data-path="${value.fullPath}" ${AppState.selectedComponents.has(value.fullPath) ? 'checked' : ''}>
                    <div class="tree-label" title="${value.fullPath}">${value.name}</div>
                `;
                
                // Add toggle listener
                if (hasChildren) {
                    const toggle = nodeElement.querySelector('.tree-toggle');
                    toggle.addEventListener('click', (e) => {
                        e.stopPropagation();
                        toggleNode(value.fullPath, nodeElement);
                    });
                }
                
                // Add checkbox listener
                const checkbox = nodeElement.querySelector('.tree-checkbox');
                checkbox.addEventListener('change', (e) => {
                    e.stopPropagation();
                    handleComponentSelect(value.fullPath, checkbox.checked);
                });
                
                // Add children container
                if (hasChildren) {
                    const childrenContainer = document.createElement('div');
                    childrenContainer.className = 'tree-children';
                    
                    // Render children
                    renderNode(value.children, level + 1, childrenContainer);
                    
                    nodeElement.appendChild(childrenContainer);
                }
                
                if (parentElement) {
                    parentElement.appendChild(nodeElement);
                } else {
                    treeContainer.appendChild(nodeElement);
                }
            }
        }
        
        renderNode(tree);
    } catch (error) {
        treeContainer.innerHTML = '<div class="tree-loading">组件树渲染失败</div>';
    }
}

/**
 * Toggle node expansion/collapse
 */
function toggleNode(fullPath, nodeElement) {
    if (AppState.expandedNodes.has(fullPath)) {
        AppState.expandedNodes.delete(fullPath);
        nodeElement.classList.add('collapsed');
    } else {
        AppState.expandedNodes.add(fullPath);
        nodeElement.classList.remove('collapsed');
    }
}

/**
 * Handle component selection
 */
function handleComponentSelect(fullPath, isSelected) {
    if (isSelected) {
        AppState.selectedComponents.add(fullPath);
        
        // If node is collapsed, also select all children
        if (!AppState.expandedNodes.has(fullPath)) {
            selectChildComponents(fullPath);
        }
    } else {
        AppState.selectedComponents.delete(fullPath);
        
        // If node is collapsed, also deselect all children
        if (!AppState.expandedNodes.has(fullPath)) {
            deselectChildComponents(fullPath);
        }
    }
    
    // Update filters
    updateComponentFilters();
}

/**
 * Select all child components
 */
function selectChildComponents(parentPath) {
    if (!AppState.parser) return;
    
    const allComponents = AppState.parser.getUniqueComponents();
    for (const component of allComponents) {
        if (component.startsWith(parentPath + '.') || component === parentPath) {
            AppState.selectedComponents.add(component);
        }
    }
}

/**
 * Deselect all child components
 */
function deselectChildComponents(parentPath) {
    if (!AppState.parser) return;
    
    const allComponents = AppState.parser.getUniqueComponents();
    for (const component of allComponents) {
        if (component.startsWith(parentPath + '.') || component === parentPath) {
            AppState.selectedComponents.delete(component);
        }
    }
}

/**
 * Update component filters
 */
function updateComponentFilters() {
    AppState.currentFilters.components = Array.from(AppState.selectedComponents);
    applyFilters();
}

/**
 * Handle component search
 */
function handleComponentSearch() {
    const searchTerm = document.getElementById('componentSearch').value.toLowerCase();
    const nodes = document.querySelectorAll('.tree-node');
    
    nodes.forEach(node => {
        const label = node.querySelector('.tree-label');
        const fullPath = node.querySelector('.tree-checkbox').dataset.path;
        
        if (searchTerm === '' || fullPath.toLowerCase().includes(searchTerm)) {
            node.style.display = 'block';
        } else {
            node.style.display = 'none';
        }
    });
}

/**
 * Reset component tree
 */
function resetComponentTree() {
    AppState.selectedComponents.clear();
    AppState.expandedNodes.clear();
    AppState.currentFilters.components = [];
    
    // Re-render component tree to show empty selection
    if (AppState.parser) {
        renderComponentTree();
    }
}

/**
 * Initialize column resizing functionality
 */
function initColumnResizing() {
    let isResizing = false;
    let currentResizer = null;
    let startX = 0;
    let startWidth = 0;
    
    // Load saved column widths
    loadColumnWidths();
    
    // Get all resizers
    const resizers = document.querySelectorAll('.resizer');
    
    // Add event listeners to resizers
    resizers.forEach(resizer => {
        resizer.addEventListener('mousedown', (e) => {
            isResizing = true;
            currentResizer = resizer;
            startX = e.pageX;
            
            // Get the parent column element
            const column = resizer.parentElement;
            startWidth = column.offsetWidth;
            
            // Add active class for visual feedback
            resizer.classList.add('active');
            
            // Prevent default behavior
            e.preventDefault();
        });
    });
    
    // Add event listeners to document
    document.addEventListener('mousemove', (e) => {
        if (!isResizing || !currentResizer) return;
        
        // Calculate new width
        const dx = e.pageX - startX;
        const newWidth = startWidth + dx;
        
        // Get the column type
        const columnType = currentResizer.dataset.column;
        
        // Update the column width
        updateColumnWidth(columnType, newWidth);
    });
    
    document.addEventListener('mouseup', () => {
        if (!isResizing || !currentResizer) return;
        
        // Remove active class
        currentResizer.classList.remove('active');

        if (AppState.messageWrap && AppState.virtualList && typeof AppState.virtualList.invalidateHeights === 'function') {
            AppState.virtualList.invalidateHeights(getListItemHeight());
        }
        
        // Reset state
        isResizing = false;
        currentResizer = null;
    });
}

/**
 * Update column width for both header and rows
 */
function updateColumnWidth(columnType, width) {
    // Minimum width constraint
    const minWidth = 50;
    if (width < minWidth) width = minWidth;
    
    // Update header column
    const headerColumn = document.querySelector(`.log-header .col-${columnType}`);
    if (headerColumn) {
        headerColumn.style.width = width + 'px';
    }
    
    // Update all log row columns
    const rowColumns = document.querySelectorAll(`.log-row .col-${columnType}`);
    rowColumns.forEach(column => {
        column.style.width = width + 'px';
    });

    // Save the new width to localStorage
    saveColumnWidths();
}

/**
 * Save column widths to localStorage
 */
function saveColumnWidths() {
    const widths = {};
    
    // Get all column types
    const columnTypes = ['line', 'time', 'level', 'file', 'fileline', 'component', 'id', 'message'];
    
    // Get current widths
    columnTypes.forEach(type => {
        const column = document.querySelector(`.log-header .col-${type}`);
        if (column) {
            widths[type] = column.offsetWidth;
        }
    });
    
    // Save to localStorage
    localStorage.setItem('logViewerColumnWidths', JSON.stringify(widths));
}

/**
 * Load column widths from localStorage
 */
function loadColumnWidths() {
    try {
        const savedWidths = localStorage.getItem('logViewerColumnWidths');
        if (savedWidths) {
            const widths = JSON.parse(savedWidths);
            
            // Apply saved widths
            Object.entries(widths).forEach(([type, width]) => {
                updateColumnWidth(type, width);
            });
        }
    } catch (error) {
        console.error('Error loading column widths:', error);
    }
}

/**
 * Export for global access
 */
window.AppState = AppState;
window.jumpToLine = jumpToLine;
window.searchInTransactions = searchInTransactions;
