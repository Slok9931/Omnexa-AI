import { Archive, Code2, FileCode2 } from "lucide-react";
import { useDispatch } from "react-redux";
import FileCard from "./FileCard";
import { openArtifact, setArtifacts } from "../redux/messageSlice";
import { createZipBlob } from "../utils/artifactUtils";

const downloadProjectZip = (artifact) => {
  const url = URL.createObjectURL(createZipBlob(artifact.files || []));
  const link = Object.assign(document.createElement("a"), {
    href: url,
    download: "Archive.zip",
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** File cards (PDF/PPTX) and project file chips that open the artifact panel. */
function MessageArtifacts({ artifacts = [] }) {
  const dispatch = useDispatch();
  if (!artifacts.length) return null;

  const open = (payload) => {
    dispatch(setArtifacts(artifacts));
    dispatch(openArtifact(payload));
  };

  return (
    <>
      {artifacts
        .filter((artifact) => artifact.url)
        .map((artifact) => (
          <FileCard key={artifact.url} {...artifact} onOpen={() => open(artifact.id)} />
        ))}
      {artifacts.some((artifact) => artifact.files?.length > 0) && (
        <div className="mt-3 flex max-w-full flex-col items-start gap-2">
          {artifacts.filter((artifact) => artifact.type === "Project" && artifact.files?.length > 0).map((artifact, index) => (
            <button
              key={`zip-${artifact.id ?? index}`}
              type="button"
              onClick={() => downloadProjectZip(artifact)}
              className="flex w-full max-w-[72%] cursor-pointer items-center gap-3 rounded-lg border border-indigo-400/20 bg-indigo-500/8 px-3 py-2.5 text-left transition-colors hover:border-indigo-400/40 hover:bg-indigo-500/12"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-indigo-500/15 text-indigo-300">
                <Archive size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-slate-200">Download all files (.zip)</span>
                <span className="mt-0.5 block truncate text-[11px] text-slate-500">{artifact.title || "Generated project"}</span>
              </span>
              <span className="shrink-0 text-[11px] text-indigo-300">Download</span>
            </button>
          ))}
          {artifacts.flatMap((artifact, artifactIndex) =>
            (artifact.files || []).map((file, fileIndex) => (
              <button
                key={`${artifact.id ?? artifactIndex}-${file.name ?? fileIndex}`}
                type="button"
                onClick={() => open({ artifactId: artifact.id, fileName: file.name })}
                className="flex w-full max-w-[72%] cursor-pointer items-center gap-3 rounded-lg border border-white/10 bg-white/4 px-3 py-2.5 text-left transition-colors hover:border-indigo-400/30 hover:bg-indigo-500/8"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-indigo-500/12 text-indigo-300">
                  <Code2 size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-slate-200">{file.name || "Generated file"}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                    <FileCode2 size={12} />
                    {artifact.title || "Generated artifact"}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] text-indigo-300">Open</span>
              </button>
            )),
          )}
        </div>
      )}
    </>
  );
}

export default MessageArtifacts;
