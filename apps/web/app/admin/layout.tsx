import type { ReactNode } from 'react';

// 全局样式统一在根布局 app/layout.tsx 按顺序引入，这里不再单独引入，避免层叠顺序错乱。
export default function AdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  return children;
}
