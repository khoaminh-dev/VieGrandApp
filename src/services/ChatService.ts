import { VpsAppService } from "./VpsAppService";

export const ChatService = {
  getCurrentUserId: () => VpsAppService.chat.currentUserId(),
  getRooms: () => VpsAppService.chat.rooms(),
  getRoom: (roomId: string) => VpsAppService.chat.room(roomId),
  markRead: (roomId: string) => VpsAppService.chat.markRead(roomId),
  subscribe: (roomId: string, handlers: any) => VpsAppService.chat.subscribe(roomId, handlers),
  subscribeRooms: (onChange: () => void) => VpsAppService.chat.subscribeRooms(onChange),
  getOrCreateChatRoom: (otherUserId: string, otherUserName: string) => VpsAppService.chat.createRoom(otherUserId, otherUserName),
  sendMessage: (chatId: string, text: string, type = "text") => VpsAppService.chat.send(chatId, text, type),
  deleteMessage: (messageId: string) => VpsAppService.chat.deleteMessage(messageId),
};
