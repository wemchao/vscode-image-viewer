import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

interface ImageInfo {
	name: string;
	uri: vscode.Uri;
	label?: string;
	relativePath: string;
}

/**
 * Custom Editor Provider for Image Viewer
 * Allows opening image files directly in the custom viewer
 */
class ImageViewerProvider implements vscode.CustomEditorProvider {
	public static readonly viewType = 'imageViewer.viewer';

	constructor(
		private readonly extensionUri: vscode.Uri,
		private readonly outputChannel: vscode.OutputChannel
	) {}

	async openCustomDocument(
		uri: vscode.Uri,
		_openContext: vscode.CustomDocumentOpenContext,
		_token: vscode.CancellationToken
	): Promise<vscode.CustomDocument> {
		this.outputChannel.appendLine(`[CustomEditor] Opening: ${uri.toString()}`);
		return { uri, dispose: () => {} };
	}

	async resolveCustomEditor(
		_document: vscode.CustomDocument,
		webviewPanel: vscode.WebviewPanel,
		_token: vscode.CancellationToken
	): Promise<void> {
		// Get the parent folder of the image
		const folderUri = vscode.Uri.joinPath(_document.uri, '..');

		// Create a temporary image browser panel for this file
		ImageBrowserPanel.createForCustomEditor(
			this.extensionUri,
			folderUri,
			webviewPanel,
			false, // non-recursive by default
			undefined,
			_document.uri // pass the opened file URI to start from it
		);
	}

	private readonly _onDidChangeCustomDocument = new vscode.EventEmitter<vscode.CustomDocumentContentChangeEvent>();
	public readonly onDidChangeCustomDocument = this._onDidChangeCustomDocument.event;

	async saveCustomDocument(_document: vscode.CustomDocument, _cancellation: vscode.CancellationToken): Promise<void> {
		// No save functionality needed
	}

	async saveCustomDocumentAs(_document: vscode.CustomDocument, _destination: vscode.Uri, _cancellation: vscode.CancellationToken): Promise<void> {
		// No save as functionality needed
	}

	async revertCustomDocument(_document: vscode.CustomDocument, _cancellation: vscode.CancellationToken): Promise<void> {
		// No revert functionality needed
	}

	async backupCustomDocument(_document: vscode.CustomDocument, _context: vscode.CustomDocumentBackupContext, _cancellation: vscode.CancellationToken): Promise<vscode.CustomDocumentBackup> {
		return { id: '', delete: () => {} };
	}

	dispose() {
		this._onDidChangeCustomDocument.dispose();
	}
}

/**
 * Manages image annotations and labels
 * Stores data in .image-viewer/annotations.txt and .image-viewer/labels.txt
 */
class AnnotationManager {
	private folderUri: vscode.Uri;
	private annotations: Map<string, string> = new Map();
	private labels: string[] = [];
	private viewerDirUri: vscode.Uri;

	constructor(folderUri: vscode.Uri) {
		this.folderUri = folderUri;
		this.viewerDirUri = folderUri;
	}

	/**
	 * Initialize by loading existing annotations and labels
	 */
	async initialize(): Promise<void> {
		await this.ensureViewerDir();
		await this.loadLabels();
		await this.loadAnnotations();
	}

	/**
	 * Get label for a specific image
	 */
	getLabel(imageName: string): string | undefined {
		return this.annotations.get(imageName);
	}

	/**
	 * Set label for an image and save to file
	 */
	async setLabel(imageName: string, label: string): Promise<void> {
		if (label) {
			this.annotations.set(imageName, label);
		} else {
			this.annotations.delete(imageName);
		}
		await this.saveAnnotations();
	}

	/**
	 * Get all label definitions
	 */
	getLabels(): string[] {
		return [...this.labels];
	}

	/**
	 * Add a new label definition
	 */
	async addLabel(label: string): Promise<void> {
		if (!this.labels.includes(label)) {
			this.labels.push(label);
			this.labels.sort();
			await this.saveLabels();
		}
	}

	/**
	 * Get all annotations as a plain object
	 */
	getAnnotations(): Record<string, string> {
		const result: Record<string, string> = {};
		this.annotations.forEach((label, name) => {
			result[name] = label;
		});
		return result;
	}

	/**
	 * Ensure .image-viewer directory exists
	 */
	private async ensureViewerDir(): Promise<void> {
		try {
			await vscode.workspace.fs.stat(this.viewerDirUri);
		} catch {
			await vscode.workspace.fs.createDirectory(this.viewerDirUri);
		}
	}

	/**
	 * Load labels from labels.txt
	 */
	private async loadLabels(): Promise<void> {
		const labelsPath = vscode.Uri.joinPath(this.viewerDirUri, 'labels.txt');
		try {
			const data = await vscode.workspace.fs.readFile(labelsPath);
			const content = Buffer.from(data).toString('utf8');
			this.labels = content.split('\n')
				.map(line => line.trim())
				.filter(line => line.length > 0);
		} catch {
			// File doesn't exist, use default labels and save them
			this.labels = ['类别1', '类别2', '类别3', '类别4', '类别5', '类别6', '类别7', '类别8', '类别9'];
			await this.saveLabels();
		}
	}

	/**
	 * Load annotations from annotations.txt (JSON lines format)
	 */
	private async loadAnnotations(): Promise<void> {
		const annotationsPath = vscode.Uri.joinPath(this.viewerDirUri, 'annotations.txt');
		try {
			const data = await vscode.workspace.fs.readFile(annotationsPath);
			const content = Buffer.from(data).toString('utf8');
			const lines = content.split('\n').filter(line => line.trim().length > 0);

			for (const line of lines) {
				try {
					const obj = JSON.parse(line);
					// Each line is: {"imageName": "label"}
					for (const [key, value] of Object.entries(obj)) {
						this.annotations.set(key, value as string);
					}
				} catch {
					// Skip invalid lines
				}
			}
		} catch {
			// File doesn't exist, start fresh
			this.annotations.clear();
		}
	}

	/**
	 * Save all annotations to annotations.txt
	 */
	private async saveAnnotations(): Promise<void> {
		const annotationsPath = vscode.Uri.joinPath(this.viewerDirUri, 'annotations.txt');

		// Build content from all annotations
		const lines: string[] = [];
		this.annotations.forEach((label, name) => {
			lines.push(JSON.stringify({ [name]: label }, null, 0));
		});

		const content = lines.join('\n') + '\n';
		await vscode.workspace.fs.writeFile(annotationsPath, Buffer.from(content, 'utf8'));
	}

	/**
	 * Save labels to labels.txt
	 */
	private async saveLabels(): Promise<void> {
		const labelsPath = vscode.Uri.joinPath(this.viewerDirUri, 'labels.txt');
		const content = this.labels.join('\n') + '\n';
		await vscode.workspace.fs.writeFile(labelsPath, Buffer.from(content, 'utf8'));
	}
}

const output = vscode.window.createOutputChannel("Image Viewer");

class ImageBrowserPanel {
	public static currentPanel: ImageBrowserPanel | undefined;
	private readonly panel: vscode.WebviewPanel;
	private readonly disposables: vscode.Disposable[] = [];
	private images: ImageInfo[] = [];
	private currentIndex: number = 0;
	private extensionUri: vscode.Uri;
	private folderUri: vscode.Uri;
	private recursive: boolean;
	private globPattern: string | undefined;
	private annotationManager: AnnotationManager | undefined;
	private currentView: 'thumbnails' | 'detail' = 'thumbnails';
	private filteredImages: ImageInfo[] = [];
	private startUri: vscode.Uri | undefined;

	public static createOrShow(extensionUri: vscode.Uri, folderUri: vscode.Uri, recursive: boolean, globPattern?: string, startUri?: vscode.Uri) {
		const column = vscode.window.activeTextEditor?.viewColumn || vscode.ViewColumn.One;

		if (ImageBrowserPanel.currentPanel) {
			ImageBrowserPanel.currentPanel.panel.reveal(column);
			ImageBrowserPanel.currentPanel.updateContent(folderUri, recursive, globPattern, startUri);
		} else {
			ImageBrowserPanel.currentPanel = new ImageBrowserPanel(extensionUri, folderUri, column, recursive, globPattern, startUri);
		}
	}

	public static createForCustomEditor(
		extensionUri: vscode.Uri,
		folderUri: vscode.Uri,
		webviewPanel: vscode.WebviewPanel,
		recursive: boolean,
		globPattern: string | undefined,
		startUri: vscode.Uri
	): ImageBrowserPanel {
		return new ImageBrowserPanel(extensionUri, folderUri, webviewPanel, recursive, globPattern, startUri);
	}

	private constructor(
		extensionUri: vscode.Uri,
		folderUri: vscode.Uri,
		columnOrPanel: vscode.ViewColumn | vscode.WebviewPanel,
		recursive: boolean,
		globPattern?: string,
		startUri?: vscode.Uri
	) {
		this.extensionUri = extensionUri;
		this.folderUri = folderUri;
		this.recursive = recursive;
		this.globPattern = globPattern;
		this.startUri = startUri;

		// Determine if we received a column or an existing webview panel
		if (columnOrPanel && typeof columnOrPanel !== 'number' && columnOrPanel['webview']) {
			// This is a WebviewPanel from custom editor
			this.panel = columnOrPanel as vscode.WebviewPanel;
		} else {
			// Create webview panel
			this.panel = vscode.window.createWebviewPanel(
				'imageViewer',
				'Image Viewer',
				columnOrPanel as vscode.ViewColumn,
				{
					enableScripts: true,
					retainContextWhenHidden: true,
					localResourceRoots: [
						vscode.Uri.joinPath(extensionUri, 'media'),
						...(vscode.workspace.workspaceFolders?.map(f => f.uri) || []),
						folderUri
					]
				}
			);
		}

		// Handle messages from webview
		this.panel.webview.onDidReceiveMessage(
			message => this.handleMessage(message),
			null,
			this.disposables
		);

		// Cleanup on panel close
		this.panel.onDidDispose(
			() => this.dispose(),
			null,
			this.disposables
		);

		// Load images
		this.updateContent(folderUri, recursive, globPattern, startUri);
	}

	private async updateContent(folderUri: vscode.Uri, recursive: boolean, globPattern?: string, startUri?: vscode.Uri) {
		// Update folder URI and recursive setting
		this.folderUri = folderUri;
		this.recursive = recursive;
		this.globPattern = globPattern;
		this.startUri = startUri;
		// Initialize annotation manager
		this.annotationManager = new AnnotationManager(folderUri);
		await this.annotationManager.initialize();

		// Scan folder for images
		if (globPattern) {
			this.images = await this.scanWithGlob(folderUri, globPattern);
		} else {
			this.images = await this.scanFolder(folderUri, recursive);
		}
		output.appendLine(`[Scan] Folder: ${folderUri.toString()} | Recursive: ${recursive} | Glob: ${globPattern || 'none'} | Found ${this.images.length} images`);
		// this.images.forEach((img, i) => {
		// 	output.appendLine(`  [${i}] ${img.name} — ${img.uri.toString()}`);
		// });

		// Find the index of startUri if provided
		if (startUri) {
			const foundIndex = this.images.findIndex(img => img.uri.toString() === startUri.toString());
			this.currentIndex = foundIndex >= 0 ? foundIndex : 0;
		} else {
			this.currentIndex = 0;
		}

		this.filteredImages = [...this.images];
		this.currentView = startUri ? 'detail' : 'thumbnails';

		// Add labels to images
		this.images.forEach(img => {
			img.label = this.annotationManager!.getLabel(img.name);
		});

		// Update localResourceRoots to include the new folder
		this.panel.webview.options = {
			enableScripts: true,
			localResourceRoots: [
				vscode.Uri.joinPath(this.extensionUri, 'media'),
				...(vscode.workspace.workspaceFolders?.map(f => f.uri) || []),
				folderUri
			]
		};

		// Reload webview
		this.panel.webview.html = this.getWebviewContent();
	}

	private async scanFolder(folderUri: vscode.Uri, recursive: boolean): Promise<ImageInfo[]> {
		const imageExtensions = ['.bmp', '.gif', '.ico', '.jpg', '.jpeg', '.png', '.svg', '.webp', '.tif', '.tiff'];
		const images: ImageInfo[] = [];

		const scanDir = async (dir: vscode.Uri): Promise<void> => {
			output.appendLine(`[scanDir] Reading: ${dir.toString()} (scheme: ${dir.scheme})`);
			let entries: [string, vscode.FileType][];
			try {
				entries = await vscode.workspace.fs.readDirectory(dir);
			} catch (e: any) {
				output.appendLine(`[scanDir] ERROR reading directory: ${e.message}`);
				return;
			}
			output.appendLine(`[scanDir] Found ${entries.length} entries`);

			for (const [name, type] of entries) {
				const entryUri = vscode.Uri.joinPath(dir, name);

				// Calculate relative path from folderUri
				const relativePath = path.relative(folderUri.fsPath, entryUri.fsPath);

				// Use bitwise AND to handle symlinks (SymbolicLink | File)
				if (type & vscode.FileType.File) {
					const ext = path.extname(name).toLowerCase();
					if (imageExtensions.includes(ext)) {
						images.push({ name, uri: entryUri, relativePath });
					} else {
						output.appendLine(`[scanDir] Skipped (ext="${ext}"): ${name}`);
					}
				} else if ((type & vscode.FileType.Directory) && recursive) {
					await scanDir(entryUri);
				} else {
					output.appendLine(`[scanDir] Skipped (type=${type}): ${name}`);
				}
			}
		};

		await scanDir(folderUri);

		// Sort alphabetically
		images.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

		return images;
	}

	private async scanWithGlob(folderUri: vscode.Uri, pattern: string): Promise<ImageInfo[]> {
		const imageExtensions = ['.bmp', '.gif', '.ico', '.jpg', '.jpeg', '.png', '.svg', '.webp', '.tif', '.tiff'];
		const images: ImageInfo[] = [];

		// Build relative glob pattern from folder
		const folderPath = folderUri.fsPath;
		const relativePattern = new vscode.RelativePattern(folderPath, '**/' + pattern);

		output.appendLine(`[scanWithGlob] Folder: ${folderPath}, Pattern: ${pattern}`);

		// Use VSCode's built-in glob search
		const uris = await vscode.workspace.findFiles(relativePattern, null /* exclude */, undefined /* maxResults */);

		for (const uri of uris) {
			const name = path.basename(uri.fsPath);
			const ext = path.extname(name).toLowerCase();
			if (!imageExtensions.includes(ext)) {
				continue;
			}
			const relativePath = path.relative(folderPath, uri.fsPath);
			images.push({ name, uri, relativePath });
		}

		images.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
		return images;
	}

	private async handleMessage(message: any) {
		switch (message.type) {
			case 'navigate':
				// Handle navigation (prev/next/jump)
				if (message.index >= 0 && message.index < this.images.length) {
					this.currentIndex = message.index;
				}
				break;
			case 'setLabel':
				// Handle label setting
				await this.handleSetLabel(message.imageName, message.label);
				break;
			case 'ready': {
				// Webview is ready, resend current state
				this.sendInitMessage();
				break;
			}
			case 'openDetail': {
				// Switch to detail view
				this.currentView = 'detail';
				this.currentIndex = message.index || 0;

				// Apply filter if provided
				if (message.filter) {
					this.applyFilter(message.filter);
				} else {
					this.filteredImages = [...this.images];
				}

				// Reload webview with detail.html
				this.panel.webview.html = this.getWebviewContent();
				break;
			}
			case 'backToGrid': {
				// Switch back to thumbnails view
				this.currentView = 'thumbnails';
				this.panel.webview.html = this.getWebviewContent();
				break;
			}
		}
	}

	/**
	 * Handle setLabel message from webview
	 */
	private async handleSetLabel(imageName: string, label: string): Promise<void> {
		if (!this.annotationManager) {
			return;
		}

		// Save the label
		await this.annotationManager.setLabel(imageName, label);

		// Update local image data
		const image = this.images.find(img => img.name === imageName);
		if (image) {
			image.label = label || undefined;
		}

		// Send updated annotations back to webview
		this.panel.webview.postMessage({
			type: 'labelsUpdated',
			annotations: this.annotationManager.getAnnotations()
		});
	}

	/**
	 * Apply filter to images
	 */
	private applyFilter(filterType: string): void {
		const annotations = this.annotationManager?.getAnnotations() || {};

		if (filterType === 'all') {
			this.filteredImages = [...this.images];
		} else if (filterType === 'unlabeled') {
			this.filteredImages = this.images.filter(img => !annotations[img.name]);
		} else if (filterType === 'labeled') {
			this.filteredImages = this.images.filter(img => annotations[img.name]);
		} else {
			// Filter by specific label
			this.filteredImages = this.images.filter(img => annotations[img.name] === filterType);
		}
	}

	/**
	 * Send init message to webview based on current view
	 */
	private sendInitMessage(): void {
		if (this.currentView === 'thumbnails') {
			const webviewImages = this.images.map(img => ({
				name: img.name,
				uri: this.panel.webview.asWebviewUri(img.uri).toString(),
				label: img.label,
				relativePath: img.relativePath
			}));
			this.panel.webview.postMessage({
				type: 'init',
				images: webviewImages,
				labels: this.annotationManager?.getLabels() || [],
				annotations: this.annotationManager?.getAnnotations() || {},
				currentIndex: this.currentIndex
			});
		} else {
			// Detail view
			const allImagesList = this.images.map(img => ({
				name: img.name,
				uri: this.panel.webview.asWebviewUri(img.uri).toString(),
				label: img.label,
				relativePath: img.relativePath
			}));
			const displayImagesList = this.filteredImages.map(img => ({
				name: img.name,
				uri: this.panel.webview.asWebviewUri(img.uri).toString(),
				label: img.label,
				relativePath: img.relativePath
			}));
			this.panel.webview.postMessage({
				type: 'init',
				images: allImagesList,
				displayList: displayImagesList,
				labels: this.annotationManager?.getLabels() || [],
				annotations: this.annotationManager?.getAnnotations() || {},
				currentIndex: this.currentIndex
			});
		}
	}

	private getWebviewContent(): string {
		// Use different HTML files based on current view
		const htmlFileName = this.currentView === 'thumbnails' ? 'thumbnails.html' : 'detail.html';
		const viewerPath = vscode.Uri.joinPath(this.extensionUri, 'media', htmlFileName);
		let html = fs.readFileSync(viewerPath.fsPath, 'utf8');

		// Update CSP for webview
		html = html.replace(
			/<meta http-equiv="Content-Security-Policy"[^>]*>/,
			'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\'; style-src \'unsafe-inline\'; img-src data: https: vscode-webview: http://localhost:*;">'
		);

		return html;
	}

	public dispose() {
		ImageBrowserPanel.currentPanel = undefined;
		this.panel.dispose();
		while (this.disposables.length) {
			const disposable = this.disposables.pop();
			if (disposable) {
				disposable.dispose();
			}
		}
	}
}

export function activate(context: vscode.ExtensionContext) {
	console.log('Image Viewer extension is now active!');

	// Register custom editor provider
	const provider = new ImageViewerProvider(context.extensionUri, output);
	context.subscriptions.push(
		vscode.window.registerCustomEditorProvider(ImageViewerProvider.viewType, provider)
	);

	const disposable = vscode.commands.registerCommand(
		'imageViewer.openFolder',
		async (resource: vscode.Uri) => {
			// Get the URI of the clicked folder
			let uri = resource;
			if (!uri) {
				// If no URI provided, check for workspace folder
				if (vscode.workspace.workspaceFolders?.[0]) {
					uri = vscode.workspace.workspaceFolders[0].uri;
				} else {
					vscode.window.showErrorMessage('No folder selected');
					return;
				}
			}

			// Ensure it's a folder
			try {
				const stat = await vscode.workspace.fs.stat(uri);
				if (stat.type !== vscode.FileType.Directory) {
					vscode.window.showErrorMessage('Please select a folder, not a file');
					return;
				}
			} catch (error) {
				vscode.window.showErrorMessage('Failed to access folder');
				return;
			}

			// Show quick pick for scan mode
			const selection = await vscode.window.showQuickPick(
				[
					{ label: '$(file) Current folder only', value: 'current' },
					{ label: '$(folder-open) Recursive (all subfolders)', value: 'recursive' },
					{ label: '$(search) Glob pattern filter', value: 'glob' }
				],
				{
					placeHolder: 'Select scan mode for images',
					title: 'Image Viewer'
				}
			);

			if (!selection) {
				return; // User cancelled
			}

			if (selection.value === 'glob') {
				const pattern = await vscode.window.showInputBox({
					prompt: 'Enter a glob pattern to match image file names (e.g. frame_*, *_mask.png, test?.jpg)',
					placeHolder: '*_mask.*',
					title: 'Image Viewer - Glob Filter',
					validateInput: (value) => {
						if (!value || !value.trim()) {
							return 'Please enter a glob pattern';
						}
						return undefined;
					}
				});

				if (!pattern) {
					return; // User cancelled
				}

				ImageBrowserPanel.createOrShow(context.extensionUri, uri, true, pattern.trim());
			} else {
				ImageBrowserPanel.createOrShow(context.extensionUri, uri, selection.value === 'recursive');
			}
		}
	);

	context.subscriptions.push(disposable);
}

export function deactivate() {
	ImageBrowserPanel.currentPanel?.dispose();
}
