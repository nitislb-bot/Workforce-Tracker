import React from 'react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';

interface Props {
  children: React.ReactNode;
}

export default function PannableZoomable({ children }: Props) {
  return (
    <TransformWrapper
      initialScale={1}
      minScale={0.5}
      maxScale={3}
      centerOnInit={true}
    >
      <TransformComponent
        wrapperClass="w-full h-full cursor-grab"
        contentClass="w-full h-full"
      >
        {children}
      </TransformComponent>
    </TransformWrapper>
  );
}
