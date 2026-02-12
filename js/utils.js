/**
 * Utility functions for UVM Log Viewer
 */

/**
 * Format number with commas
 */
function formatNumber(num) {
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Escape HTML special characters
 */
function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

/**
 * Parse time string to nanoseconds
 * Supports: @ 0ns, @ 100ns, @ 1.5us, @ 2ms
 */
function parseTime(timeStr) {
    if (!timeStr) return null;
    
    const match = timeStr.match(/@\s*([\d.]+)\s*(ns|us|ms|s)?/i);
    if (!match) return null;
    
    const value = parseFloat(match[1]);
    const unit = (match[2] || 'ns').toLowerCase();
    
    switch (unit) {
        case 'ns': return value;
        case 'us': return value * 1000;
        case 'ms': return value * 1000000;
        case 's': return value * 1000000000;
        default: return value;
    }
}

/**
 * Format time for display
 */
function formatTime(ns) {
    if (ns === null || ns === undefined) return '-';
    if (ns >= 1000000000) return (ns / 1000000000).toFixed(3) + 's';
    if (ns >= 1000000) return (ns / 1000000).toFixed(3) + 'ms';
    if (ns >= 1000) return (ns / 1000).toFixed(3) + 'us';
    return ns + 'ns';
}

/**
 * Debounce function
 */
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

/**
 * Throttle function
 */
function throttle(func, limit) {
    let inThrottle;
    return function executedFunction(...args) {
        if (!inThrottle) {
            func(...args);
            inThrottle = true;
            setTimeout(() => inThrottle = false, limit);
        }
    };
}

/**
 * Binary search in sorted array
 */
function binarySearch(arr, target, comparator = (a, b) => a - b) {
    let left = 0;
    let right = arr.length - 1;
    
    while (left <= right) {
        const mid = Math.floor((left + right) / 2);
        const cmp = comparator(arr[mid], target);
        
        if (cmp === 0) return mid;
        if (cmp < 0) left = mid + 1;
        else right = mid - 1;
    }
    
    return -1;
}

/**
 * Find range of values in sorted array
 */
function findRange(arr, min, max, getter = x => x) {
    const result = [];
    for (let i = 0; i < arr.length; i++) {
        const val = getter(arr[i]);
        if (val >= min && val <= max) {
            result.push(i);
        }
    }
    return result;
}

/**
 * Chunk array for processing
 */
function chunkArray(array, size) {
    const chunks = [];
    for (let i = 0; i < array.length; i += size) {
        chunks.push(array.slice(i, i + size));
    }
    return chunks;
}

/**
 * Memory-efficient string storage
 * Uses array of chunks to avoid large string concatenation
 */
class StringStorage {
    constructor() {
        this.chunks = [];
        this.currentChunk = '';
        this.chunkSize = 10000;
        this.totalLength = 0;
    }
    
    append(str) {
        this.currentChunk += str + '\n';
        if (this.currentChunk.length >= this.chunkSize) {
            this.chunks.push(this.currentChunk);
            this.currentChunk = '';
        }
        this.totalLength++;
    }
    
    finalize() {
        if (this.currentChunk) {
            this.chunks.push(this.currentChunk);
        }
        return this;
    }
    
    getLine(lineNum) {
        // Calculate which chunk contains this line
        let count = 0;
        for (const chunk of this.chunks) {
            const lines = chunk.split('\n');
            if (count + lines.length > lineNum) {
                return lines[lineNum - count];
            }
            count += lines.length;
        }
        return null;
    }
    
    getRange(start, end) {
        const result = [];
        let count = 0;
        for (const chunk of this.chunks) {
            const lines = chunk.split('\n');
            for (let i = 0; i < lines.length - 1; i++) {
                if (count >= start && count < end) {
                    result.push(lines[i]);
                }
                count++;
                if (count >= end) return result;
            }
        }
        return result;
    }
}

/**
 * Simple event emitter
 */
class EventEmitter {
    constructor() {
        this.events = {};
    }
    
    on(event, callback) {
        if (!this.events[event]) {
            this.events[event] = [];
        }
        this.events[event].push(callback);
    }
    
    off(event, callback) {
        if (!this.events[event]) return;
        this.events[event] = this.events[event].filter(cb => cb !== callback);
    }
    
    emit(event, ...args) {
        if (!this.events[event]) return;
        this.events[event].forEach(callback => callback(...args));
    }
}

/**
 * Async queue for processing tasks
 */
class AsyncQueue {
    constructor(concurrency = 1) {
        this.concurrency = concurrency;
        this.running = 0;
        this.queue = [];
    }
    
    add(task) {
        return new Promise((resolve, reject) => {
            this.queue.push({ task, resolve, reject });
            this.process();
        });
    }
    
    async process() {
        if (this.running >= this.concurrency || this.queue.length === 0) {
            return;
        }
        
        this.running++;
        const { task, resolve, reject } = this.queue.shift();
        
        try {
            const result = await task();
            resolve(result);
        } catch (error) {
            reject(error);
        } finally {
            this.running--;
            this.process();
        }
    }
}

/**
 * Virtual list renderer
 * Efficiently renders large lists by only rendering visible items
 */
class VirtualList {
    constructor(container, options = {}) {
        this.container = container;
        this.itemHeight = options.itemHeight || 40;
        this.variableHeight = options.variableHeight || false;
        this.totalItems = options.totalItems || 0;
        this.renderItem = options.renderItem || (() => document.createElement('div'));
        this.bufferSize = options.bufferSize || 5;
        
        this.visibleItems = [];
        this.scrollTop = 0;
        this.itemHeights = [];
        this.prefixHeights = [0];
        this.isReflowing = false;
        
        this.init();
    }
    
    init() {
        this.container.style.position = 'relative';
        this.container.style.overflow = 'auto';
        
        this.content = document.createElement('div');
        this.content.style.position = 'relative';
        this.container.appendChild(this.content);
        
        this.container.addEventListener('scroll', throttle(() => {
            this.updateVisibleItems();
        }, 16));
        
        this.initializeHeights();
        this.updateTotalHeight();
        this.updateVisibleItems();
    }

    initializeHeights() {
        this.itemHeights = new Array(this.totalItems).fill(this.itemHeight);
        this.prefixHeights = new Array(this.totalItems + 1);
        this.prefixHeights[0] = 0;
        for (let i = 0; i < this.totalItems; i++) {
            this.prefixHeights[i + 1] = this.prefixHeights[i] + this.itemHeights[i];
        }
    }
    
    updateTotalHeight() {
        if (this.variableHeight) {
            this.content.style.height = this.getOffsetForIndex(this.totalItems) + 'px';
            return;
        }
        this.content.style.height = (this.totalItems * this.itemHeight) + 'px';
    }
    
    updateVisibleItems() {
        this.scrollTop = this.container.scrollTop;
        const containerHeight = this.container.clientHeight;

        let startIndex;
        let endIndex;

        if (this.variableHeight) {
            startIndex = Math.max(0, this.findIndexByOffset(this.scrollTop) - this.bufferSize);
            endIndex = Math.min(
                this.totalItems,
                this.findIndexByOffset(this.scrollTop + containerHeight) + this.bufferSize + 1
            );
        } else {
            startIndex = Math.max(0, Math.floor(this.scrollTop / this.itemHeight) - this.bufferSize);
            endIndex = Math.min(
                this.totalItems,
                Math.ceil((this.scrollTop + containerHeight) / this.itemHeight) + this.bufferSize
            );
        }
        
        this.renderRange(startIndex, endIndex);
    }
    
    renderRange(start, end) {
        // Remove items that are no longer visible
        this.visibleItems = this.visibleItems.filter(item => {
            if (item.index < start || item.index >= end) {
                item.element.remove();
                return false;
            }
            return true;
        });
        
        // Add new visible items
        const existingIndices = new Set(this.visibleItems.map(item => item.index));
        
        let minChangedIndex = -1;
        for (let i = start; i < end; i++) {
            if (!existingIndices.has(i)) {
                const element = this.renderItem(i);
                element.style.position = 'absolute';
                element.style.top = this.getOffsetForIndex(i) + 'px';
                if (!this.variableHeight) {
                    element.style.height = this.itemHeight + 'px';
                }
                element.style.left = '0';
                element.style.right = '0';
                this.content.appendChild(element);
                this.visibleItems.push({ index: i, element });

                if (this.variableHeight) {
                    const measured = element.offsetHeight || this.itemHeight;
                    if (measured !== this.itemHeights[i]) {
                        this.itemHeights[i] = measured;
                        if (minChangedIndex === -1 || i < minChangedIndex) {
                            minChangedIndex = i;
                        }
                    }
                }
            } else if (this.variableHeight) {
                const existing = this.visibleItems.find(item => item.index === i);
                if (existing) {
                    existing.element.style.top = this.getOffsetForIndex(i) + 'px';
                }
            }
        }

        if (this.variableHeight && minChangedIndex !== -1) {
            this.rebuildPrefixHeightsFrom(minChangedIndex);
            this.updateTotalHeight();
            if (!this.isReflowing) {
                this.isReflowing = true;
                this.updateVisibleItems();
                this.isReflowing = false;
            }
        }
    }
    
    setTotalItems(count) {
        this.totalItems = count;
        this.initializeHeights();
        this.updateTotalHeight();
        this.updateVisibleItems();
    }
    
    scrollToIndex(index) {
        this.container.scrollTop = this.getOffsetForIndex(index);
    }

    getOffsetForIndex(index) {
        if (!this.variableHeight) {
            return index * this.itemHeight;
        }
        const safeIndex = Math.max(0, Math.min(index, this.totalItems));
        return this.prefixHeights[safeIndex] || 0;
    }

    rebuildPrefixHeightsFrom(startIndex = 0) {
        const safeStart = Math.max(0, Math.min(startIndex, this.totalItems));
        if (safeStart === 0) {
            this.prefixHeights[0] = 0;
        }
        for (let i = safeStart; i < this.totalItems; i++) {
            this.prefixHeights[i + 1] = this.prefixHeights[i] + this.itemHeights[i];
        }
    }

    findIndexByOffset(offset) {
        if (!this.variableHeight) {
            return Math.floor(offset / this.itemHeight);
        }
        let left = 0;
        let right = this.totalItems;
        const target = Math.max(0, offset);

        while (left < right) {
            const mid = Math.floor((left + right) / 2);
            if (this.prefixHeights[mid] <= target) {
                left = mid + 1;
            } else {
                right = mid;
            }
        }

        return Math.max(0, left - 1);
    }

    invalidateHeights(newEstimatedHeight) {
        if (typeof newEstimatedHeight === 'number' && newEstimatedHeight > 0) {
            this.itemHeight = newEstimatedHeight;
        }
        this.initializeHeights();
        this.updateTotalHeight();
        this.updateVisibleItems();
    }
}

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        formatNumber,
        escapeHtml,
        parseTime,
        formatTime,
        debounce,
        throttle,
        binarySearch,
        findRange,
        chunkArray,
        StringStorage,
        EventEmitter,
        AsyncQueue,
        VirtualList
    };
}
