import React from 'react'
import Markdown from 'react-markdown'

function MessageBubble({role, content, images}) {
  const isUSer = role === 'user';
  return (
    <div className={`flex ${isUSer ? 'justify-end' : 'justify-start'} mb-2`}>
      <div className={`w-fit max-w-[92vw] md:max-w-[72%] px-4 py-2.5 rounded-2xl wrap-break-word overflow-hidden leading-relaxed ${isUSer ? 'bg-linear-to-br from-indigo-500 to-violet-700 text-white rounded-tr-sm' : 'text-slate-200 rounded-tl-sm'}`}>
        {images && images.length > 0 && (
          <div className="flex flex-wrap gap-3 mt-4">
            {images.map((image, index) => (
              <img key={index} src={image} loading="lazy" alt={`Generated ${index}`} onError={(e) => e.currentTarget.remove()} className="w-40 h-28 rounded-xl object-cover border border-white/10 cursor-zoom-in hover:opacity-90 transition" />
            ))}
          </div>
        )}
        <Markdown>
          {content}
        </Markdown>
      </div>
    </div>
  )
}

export default MessageBubble
