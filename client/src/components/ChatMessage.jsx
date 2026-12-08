import React from 'react'
import { useSelector } from 'react-redux'
import MessageBubble from './MessageBubble';

function ChatMessage() {
    const { selectedConversation } = useSelector((state) => state.conversation);
    const { messages } = useSelector((state) => state.message);
  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-5 scrollbar-none [&::-webkit-scrollbar]:hidden">
      {selectedConversation && messages.length > 0 ? (
        <div className="space-y-5">
            {messages?.map((message, index) => (
              <div key={message?._id ?? `${message?.role}-${index}`}>
                    <MessageBubble role={message?.role} content={message?.content} images={message?.images} />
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
