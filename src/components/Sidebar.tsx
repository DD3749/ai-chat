import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useChatStore } from '../stores/chatStore';

export default function Sidebar() {
  const { conversations, activeId, createConversation, deleteConversation, setActiveId } = useChatStore();
  const navigate = useNavigate();
  const { id: urlId } = useParams(); // 获取当前 URL 中的路由 ID

  const handleNewChat = async () => {
    const newId = await createConversation('新对话');
    navigate(`/chat/${newId}`); // 编程式导航
  };

  const handleSelectChat = (id: string) => {
    setActiveId(id);
    navigate(`/chat/${id}`);
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation(); // 阻止事件冒泡触发选中
    await deleteConversation(id);
    if (activeId === id) {
      navigate('/'); // 如果删除的是当前正处于的对话，则跳回首页
    }
  };

  const handleGotoSettings = () => {
    navigate('/settings');
  };

  return (
    <div className="sidebar">
      <div className="sidebar-header">
        <button className="new-chat-btn" onClick={handleNewChat}>
          + 新建对话
        </button>
      </div>
      
      <div className="conversation-list">
        {conversations.map(conv => {
          // 当前选中的判断以 URL ID 或全局 ActiveId 结合评估
          const isActive = urlId === conv.id || activeId === conv.id;
          return (
            <div 
              key={conv.id} 
              className={`conversation-item ${isActive ? 'active' : ''}`}
              onClick={() => handleSelectChat(conv.id)}
            >
              <div className="conv-title">{conv.title}</div>
              <button 
                className="delete-btn"
                onClick={(e) => handleDelete(e, conv.id)}
                title="删除会话"
              >
                ×
              </button>
            </div>
          )
        })}
      </div>

      <div className="sidebar-footer">
        <button className="settings-btn" onClick={handleGotoSettings}>
          ⚙️ 系统设置
        </button>
      </div>
    </div>
  );
}
