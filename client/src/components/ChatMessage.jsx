import React from 'react'
import { Code2, FileCode2 } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux'
import MessageBubble from './MessageBubble';
import FileCard from './FileCard';
import { openArtifact, setArtifacts } from '../redux/messageSlice';

function ChatMessage() {
    const { selectedConversation } = useSelector((state) => state.conversation);
    const { messages } = useSelector((state) => state.message);
  const dispatch = useDispatch();
  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-5 scrollbar-none [&::-webkit-scrollbar]:hidden">
      {selectedConversation && messages.length > 0 ? (
        <div className="space-y-5">
            {messages?.map((message, index) => (
              <div key={message?._id ?? `${message?.role}-${index}`}>
                    <MessageBubble role={message?.role} content={message?.content} images={message?.images} />
                    {message?.artifacts?.filter((artifact) => artifact.url).map((artifact) => (
                      <FileCard
                        key={artifact.url}
                        {...artifact}
                        onOpen={() => {
                          dispatch(setArtifacts(message.artifacts));
                          dispatch(openArtifact(artifact.id));
                        }}
                      />
                    ))}
                    {message?.artifacts?.some((artifact) => artifact.files?.length > 0) && (
                      <div className="mt-3 flex max-w-full flex-col items-start gap-2">
                        {message.artifacts.flatMap((artifact, artifactIndex) =>
                          (artifact.files || []).map((file, fileIndex) => (
                            <button
                              key={`${artifact.id ?? artifactIndex}-${file.name ?? fileIndex}`}
                              type="button"
                              onClick={() => {
                                dispatch(setArtifacts(message.artifacts));
                                dispatch(openArtifact({ artifactId: artifact.id, fileName: file.name }));
                              }}
                              className="flex w-full max-w-[72%] items-center gap-3 rounded-lg border border-white/10 bg-white/4 px-3 py-2.5 text-left transition-colors hover:border-indigo-400/30 hover:bg-indigo-500/8 cursor-pointer"
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-indigo-500/12 text-indigo-300">
                                <Code2 size={16} />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-xs font-medium text-slate-200">{file.name || 'Generated file'}</span>
                                <span className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                                  <FileCode2 size={12} />
                                  {artifact.title || 'Generated artifact'}
                                </span>
                              </span>
                              <span className="shrink-0 text-[11px] text-indigo-300">Open</span>
                            </button>
                          )),
                        )}
                      </div>
                    )}
                </div>
            ))}
        </div>
      ) : (
        <div className="h-full flex flex-col items-center justify-center gap-4 text-center">
            <img src="/Logo.png" alt="Omnexa AI Logo" className="h-12 mx-auto" />
            <img src="/Name.png" alt="Omnexa AI Logo" className="h-12 mx-auto" />
            <p className="text-[15px] font-semibold text-slate-400 tracking-tight">
                How can I assist you today?
            </p>
            <p className='text-[13px] text-slate-600 max-w-65 leading-relaxed'>
                Ask me anything - code, ideas, explanations, or just a quick questions.
            </p>
        </div>
      )}
    </div>
  )
}

export default ChatMessage
