"use client";

import { Sidebar } from "primereact/sidebar";
import type { ReactNode } from "react";

/** The empty right-hand panel the task lists open their details in (/tasks and /tasks2 share it). */
export function SidePanel({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Sidebar
      visible={visible}
      position="right"
      onHide={onClose}
      blockScroll={false}
      className="w-full sm:w-[30rem]"
      pt={{ content: { className: "px-5 pb-6" } }}
    >
      {children}
    </Sidebar>
  );
}
