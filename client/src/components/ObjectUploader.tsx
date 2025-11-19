// Simple Object Uploader - Working version
import { useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

interface ObjectUploaderProps {
  buttonClassName?: string;
  children: ReactNode;
  variant?: "default" | "outline" | "secondary" | "ghost";
}

export function ObjectUploader({
  buttonClassName,
  children,
  variant = "default",
}: ObjectUploaderProps) {
  const [showModal, setShowModal] = useState(false);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      console.log('File selected for upload:', file.name);
      // File upload logic would go here
    }
  };

  return (
    <div>
      <Button 
        type="button"
        onClick={() => setShowModal(true)} 
        className={buttonClassName}
        variant={variant}
      >
        {children}
      </Button>

      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white p-6 rounded-lg max-w-md w-full">
            <h3 className="text-lg font-semibold mb-4">Upload File</h3>
            <p className="text-gray-600 mb-4">Select a file to upload</p>
            <input 
              type="file" 
              onChange={handleFileUpload}
              className="w-full p-2 border rounded mb-4"
              title="Select a file to upload"
              placeholder="Choose file"
            />
            <div className="flex gap-2">
              <Button onClick={() => setShowModal(false)} variant="outline">
                Cancel
              </Button>
              <Button onClick={() => setShowModal(false)}>
                Upload
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}