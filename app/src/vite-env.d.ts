/// <reference types="vite/client" />

// Chrome and Edge only, so TypeScript does not know these yet.
interface Window {
  showDirectoryPicker(options: {
    id: string
    mode: 'readwrite'
    startIn: 'documents'
  }): Promise<FileSystemDirectoryHandle>
}
interface FileSystemDirectoryHandle {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
}
