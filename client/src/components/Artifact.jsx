import {
  Code2,
  Download,
  FileCode2,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import MarkdownRenderer from './Markdown';

function Artifact() {
  const { artifacts } = useSelector((state) => state.message);
  const artifact = artifacts?.[artifacts.length - 1];
  const files = Array.isArray(artifact?.files) ? artifact.files : [];
  const firstFileName = files[0]?.name || '';
  const [collapsed, setCollapsed] = useState(files.length === 0);
  const [activeFileName, setActiveFileName] = useState(firstFileName);
  const activeFile = files.find((file) => file.name === activeFileName) || files[0];
  const fileContent = typeof activeFile?.content === 'string' ? activeFile.content : '';
  const extension = activeFile?.name.split('.').pop()?.toLowerCase();
  const languageByExtension = {
    css: 'css',
    html: 'html',
    js: 'javascript',
    jsx: 'javascript',
    json: 'json',
    md: 'markdown',
    py: 'python',
    sh: 'bash',
    ts: 'typescript',
    tsx: 'typescript',
  };
  const language = languageByExtension[extension] || extension || 'text';

  useEffect(() => {
    setActiveFileName(firstFileName);
    setCollapsed(files.length === 0);
  }, [artifact?.id, firstFileName, files.length]);

  const downloadFile = () => {
    if (!activeFile) return;
    const blob = new Blob([fileContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFile.name.split('/').pop() || 'artifact.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside className={`hidden lg:flex h-full min-h-0 flex-col overflow-hidden shrink-0 border-l border-white/8 bg-[#0d0f14] transition-[width] duration-200 ${collapsed ? 'w-14' : 'w-[min(42vw,480px)] min-w-[320px]'}`}>
      <header className={`h-14 shrink-0 border-b border-white/6 flex items-center ${collapsed ? 'justify-center px-2' : 'gap-3 px-4'}`}>
        <button
          type="button"
          aria-label={collapsed ? 'Expand artifacts panel' : 'Collapse artifacts panel'}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand artifacts panel' : 'Collapse artifacts panel'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent text-slate-500 transition-colors hover:bg-white/5 hover:text-slate-200 cursor-pointer"
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
        </button>
        {!collapsed && (
          <>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-indigo-400/20 bg-indigo-500/10 text-indigo-400">
                <Code2 size={14} />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-[13px] font-medium text-slate-200">
                  {artifact?.title || 'Artifacts'}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {files.length ? `${files.length} ${files.length === 1 ? 'file' : 'files'}` : 'Project files'}
                </p>
              </div>
            </div>
            {activeFile && (
              <button
                type="button"
                aria-label="Download file"
                title="Download file"
                onClick={downloadFile}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent text-slate-500 transition-colors hover:bg-white/5 hover:text-slate-200 cursor-pointer"
              >
                <Download size={15} />
              </button>
            )}
          </>
        )}
      </header>

      {!collapsed && (
        files.length > 0 ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div role="tablist" aria-label="Artifact files" className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/6 px-3 pt-2">
              {files.map((file) => (
                <button
                  key={file.name}
                  type="button"
                  role="tab"
                  aria-selected={activeFile?.name === file.name}
                  title={file.name}
                  onClick={() => setActiveFileName(file.name)}
                  className={`flex max-w-48 shrink-0 items-center gap-2 border-b-2 px-2.5 py-2 text-xs transition-colors cursor-pointer ${activeFile?.name === file.name ? 'border-indigo-400 text-slate-100' : 'border-transparent text-slate-500 hover:text-slate-300'}`}
                >
                  <FileCode2 size={14} className="shrink-0" />
                  <span className="truncate">{file.name}</span>
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-auto bg-[#090b10]">
              <div className="p-1 text-[12px] leading-5 text-slate-300 [&_pre]:min-h-full [&_pre]:rounded-none [&_pre]:border-0 [&_pre]:bg-transparent [&_pre]:shadow-none [&_pre]:text-xs">
                <MarkdownRenderer content={`\`\`\`${language}\n${fileContent}\n\`\`\``} />
              </div>
            </div>
            <div className="shrink-0 border-t border-white/6 px-4 py-2 text-[11px] text-slate-500">
              {activeFile?.name}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 items-center justify-center px-6 text-center">
            <div className="flex max-w-64 flex-col items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/8 bg-white/3 text-slate-500">
                <Code2 size={20} />
              </div>
              <p className="text-sm font-medium text-slate-300">No artifacts yet</p>
              <p className="text-xs leading-5 text-slate-500">Generated project files will appear here.</p>
            </div>
          </div>
        )
      )}
    </aside>
  );
}

export default Artifact;
