import { API_URL } from "./axios";
import { openArtifact, setArtifacts } from "../redux/messageSlice";

export const uploadedPdfArtifact = ({ id, filename, page = 1 }) => ({
  id: `uploaded-${id}`,
  title: filename || "Uploaded PDF",
  format: "pdf",
  url: `${(API_URL || "").replace(/\/$/, "")}/agent/documents/${encodeURIComponent(id)}/pdf`,
  page,
});

export const showPdfArtifact = ({ id, filename, page = 1, artifacts, dispatch }) => {
  const artifact = uploadedPdfArtifact({ id, filename, page });
  dispatch(setArtifacts([...artifacts.filter((item) => item.id !== artifact.id), artifact]));
  dispatch(openArtifact(artifact.id));
};
