#!/usr/bin/env python3
"""
SentinelFace - FaceForensics++ C23 Model Training Pipeline
This script provides a complete end-to-end pipeline to train a deepfake detection model
using your downloaded FaceForensics++ C23 dataset (MP4 videos and CSV metadata).

Prerequisites:
  pip install torch torchvision opencv-python numpy Pillow pandas scikit-learn

How to use:
  1. Organize your videos (e.g., in folders 'real' and 'fake') or place them alongside the CSV.
  2. Run this script to extract frames, crop face regions, and train the model.
  3. Upload the resulting 'faceforensics_c23_model.pth' to the SentinelFace UI.
"""

import os
import sys
import argparse
import pandas as pd
import numpy as np
import cv2
from PIL import Image
import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import Dataset, DataLoader
import torchvision.transforms as transforms
import torchvision.models as models
from sklearn.model_selection import train_test_split

# Depthwise Separable Convolution block (standard building block of XceptionNet)
class DepthwiseSeparableConv(nn.Module):
    def __init__(self, in_channels, out_channels, kernel_size, stride=1, padding=0, bias=False):
        super(DepthwiseSeparableConv, self).__init__()
        self.depthwise = nn.Conv2d(in_channels, in_channels, kernel_size, stride, padding, groups=in_channels, bias=bias)
        self.pointwise = nn.Conv2d(in_channels, out_channels, 1, 1, 0, bias=bias)

    def forward(self, x):
        out = self.depthwise(x)
        out = self.pointwise(out)
        return out

# Dual-Stream Spatial-Spectral Architecture (Combines deep spatial CNN features with FFT/Laplacian Spectral analysis)
class XceptionNet(nn.Module):
    def __init__(self, num_classes=2):
        super(XceptionNet, self).__init__()
        self.num_classes = num_classes
        
        # Stream 1: Spatial ResNet-50 backbone
        try:
            from torchvision.models import resnet50, ResNet50_Weights
            self.spatial_backbone = resnet50(weights=ResNet50_Weights.DEFAULT)
        except ImportError:
            try:
                self.spatial_backbone = models.resnet50(pretrained=True)
            except Exception:
                self.spatial_backbone = models.resnet50(pretrained=False)
        
        # Modify the fully connected layer of the spatial backbone to output a rich feature vector of size 512
        num_features = self.spatial_backbone.fc.in_features
        self.spatial_backbone.fc = nn.Sequential(
            nn.Linear(num_features, 512),
            nn.ReLU(inplace=True),
            nn.Dropout(p=0.3)
        )
        
        # Stream 2: Spectral (Frequency) Feature Extractor
        # Processes high-frequency artifacts (from GAN grids / upsampling)
        self.spectral_extractor = nn.Sequential(
            DepthwiseSeparableConv(3, 16, kernel_size=3, stride=2, padding=1), # 150x150 -> 75x75
            nn.BatchNorm2d(16),
            nn.ReLU(inplace=True),
            DepthwiseSeparableConv(16, 32, kernel_size=3, stride=2, padding=1), # 75x75 -> 38x38
            nn.BatchNorm2d(32),
            nn.ReLU(inplace=True),
            nn.AdaptiveAvgPool2d((1, 1)), # 32x1x1
            nn.Flatten(),
            nn.Linear(32, 32),
            nn.ReLU(inplace=True)
        )
        
        # Fusion Classifier Head (Combines Spatial + Spectral features)
        self.classifier = nn.Sequential(
            nn.Linear(512 + 32, 128),
            nn.ReLU(inplace=True),
            nn.Dropout(p=0.4),
            nn.Linear(128, num_classes)
        )

    def forward(self, x):
        # 1. Spatial Stream
        # x input is [Batch, 3, 299, 299]
        spatial_feats = self.spatial_backbone(x) # -> [Batch, 512]
        
        # 2. Spectral Stream (computed on the fly via Laplacian/gradient filtering of the batch)
        # We can extract the high-frequency residual directly in PyTorch by subtracting a blurred version,
        # or applying a simple 2D Laplacian-like kernel across color channels.
        # Let's apply a 3x3 Laplacian edge-detection filter to highlight high-frequency noise
        laplacian_kernel = torch.tensor([
            [-1., -1., -1.],
            [-1.,  8., -1.],
            [-1., -1., -1.]
        ], dtype=x.dtype, device=x.device).view(1, 1, 3, 3).repeat(3, 1, 1, 1)
        
        # Perform group-wise convolution to get Laplacian high-frequency map
        # using padding=1 to keep shape identical [Batch, 3, 299, 299]
        high_freq_map = torch.abs(torch.nn.functional.conv2d(x, laplacian_kernel, padding=1, groups=3))
        
        # Resize/Pooling to 150x150 for the spectral extractor to run fast
        high_freq_resized = torch.nn.functional.interpolate(high_freq_map, size=(150, 150), mode='bilinear', align_corners=False)
        spectral_feats = self.spectral_extractor(high_freq_resized) # -> [Batch, 32]
        
        # 3. Concatenate and Classify
        fused = torch.cat((spatial_feats, spectral_feats), dim=1) # -> [Batch, 544]
        return self.classifier(fused)

# Face extractor utility using OpenCV Haar Cascades
def extract_face(img):
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    cascade_path = cv2.data.haarcascades + 'haarcascade_frontalface_default.xml'
    face_cascade = cv2.CascadeClassifier(cascade_path)
    
    faces = face_cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(40, 40))
    if len(faces) == 0:
        return None
        
    # Get largest face region
    x, y, w, h = max(faces, key=lambda f: f[2] * f[3])
    
    # 30% padding around face
    pad_y = int(h * 0.3)
    pad_x = int(w * 0.3)
    h_img, w_img, _ = img.shape
    
    y1 = max(0, y - pad_y)
    y2 = min(h_img, y + h + pad_y)
    x1 = max(0, x - pad_x)
    x2 = min(w_img, x + w + pad_x)
    
    cropped = img[y1:y2, x1:x2]
    return cv2.cvtColor(cropped, cv2.COLOR_BGR2RGB)

def preprocess_dataset(data_dir, output_dir, max_frames_per_video=10):
    """
    Extracts face frames from MP4 videos and organizes them into face image datasets.
    """
    print("=== Phase 1: Preprocessing Videos (Frame & Face Extraction) ===")
    os.makedirs(os.path.join(output_dir, "real"), exist_ok=True)
    os.makedirs(os.path.join(output_dir, "fake"), exist_ok=True)
    
    video_records = []
    
    # Search for MP4s recursively in the data directory
    for root, dirs, files in os.walk(data_dir):
        for file in files:
            if file.endswith((".mp4", ".avi", ".mov")):
                full_path = os.path.join(root, file)
                # Simple label determination from directory name
                label = "fake"
                if any(x in root.lower() or x in file.lower() for x in ["real", "original", "authentic"]):
                    label = "real"
                video_records.append((full_path, label))
                
    if not video_records:
        print(f"Error: No video files found in {data_dir}")
        print("Please verify the path or folder structure of your Kaggle download.")
        return False

    print(f"Found {len(video_records)} videos. Commencing face extraction...")
    
    extracted_count = 0
    for idx, (vid_path, label) in enumerate(video_records):
        print(f"[{idx+1}/{len(video_records)}] Processing: {os.path.basename(vid_path)} ({label})")
        
        cap = cv2.VideoCapture(vid_path)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        if total_frames <= 0:
            continue
            
        # Select frames uniformly
        frame_indices = np.linspace(0, total_frames - 1, min(max_frames_per_video, total_frames), dtype=int)
        
        frames_extracted = 0
        for f_idx in frame_indices:
            cap.set(cv2.CAP_PROP_POS_FRAMES, f_idx)
            ret, frame = cap.read()
            if not ret:
                break
                
            face = extract_face(frame)
            if face is not None:
                out_name = f"{os.path.splitext(os.path.basename(vid_path))[0]}_f{f_idx}.jpg"
                out_path = os.path.join(output_dir, label, out_name)
                Image.fromarray(face).save(out_path)
                frames_extracted += 1
                extracted_count += 1
                
        cap.release()
        
    print(f"Preprocessing finished. Extracted {extracted_count} face images in total under '{output_dir}'.")
    return True

class FaceDataset(Dataset):
    def __init__(self, image_paths, labels, transform=None):
        self.image_paths = image_paths
        self.labels = labels
        self.transform = transform

    def __len__(self):
        return len(self.image_paths)

    def __getitem__(self, idx):
        img_path = self.image_paths[idx]
        image = Image.open(img_path).convert("RGB")
        label = self.labels[idx]
        
        if self.transform:
            image = self.transform(image)
            
        return image, label

def train_model(preprocessed_dir, model_out_path, epochs=10, batch_size=32, lr=1e-4):
    print("\n=== Phase 2: Neural Network Fine-Tuning ===")
    
    # Gather extracted face image datasets
    real_dir = os.path.join(preprocessed_dir, "real")
    fake_dir = os.path.join(preprocessed_dir, "fake")
    
    image_paths = []
    labels = [] # 0: Real, 1: Fake
    
    if os.path.exists(real_dir):
        for f in os.listdir(real_dir):
            if f.endswith((".jpg", ".png", ".jpeg")):
                image_paths.append(os.path.join(real_dir, f))
                labels.append(0)
                
    if os.path.exists(fake_dir):
        for f in os.listdir(fake_dir):
            if f.endswith((".jpg", ".png", ".jpeg")):
                image_paths.append(os.path.join(fake_dir, f))
                labels.append(1)
                
    if not image_paths:
        print("Error: No preprocessed face images found. Run the video preprocessor first.")
        return
        
    print(f"Total image training samples loaded: {len(image_paths)} (Real: {labels.count(0)}, Fake: {labels.count(1)})")
    
    # Train-val split
    train_paths, val_paths, train_labels, val_labels = train_test_split(
        image_paths, labels, test_size=0.2, random_state=42, stratify=labels
    )
    
    # Define standard transforms (input 299x299, matching faceforensics_inference.py)
    train_transform = transforms.Compose([
        transforms.Resize((299, 299)),
        transforms.RandomHorizontalFlip(),
        transforms.RandomRotation(15),
        transforms.ColorJitter(brightness=0.1, contrast=0.1),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.5, 0.5, 0.5], std=[0.5, 0.5, 0.5])
    ])
    
    val_transform = transforms.Compose([
        transforms.Resize((299, 299)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.5, 0.5, 0.5], std=[0.5, 0.5, 0.5])
    ])
    
    train_dataset = FaceDataset(train_paths, train_labels, transform=train_transform)
    val_dataset = FaceDataset(val_paths, val_labels, transform=val_transform)
    
    train_loader = DataLoader(train_dataset, batch_size=batch_size, shuffle=True, num_workers=2, pin_memory=True)
    val_loader = DataLoader(val_dataset, batch_size=batch_size, shuffle=False, num_workers=2, pin_memory=True)
    
    # Initialize compatibility model
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Running neural operations on target device: {device}")
    
    model = XceptionNet(num_classes=2).to(device)
    
    criterion = nn.CrossEntropyLoss()
    optimizer = optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs)
    
    best_acc = 0.0
    
    for epoch in range(epochs):
        model.train()
        running_loss = 0.0
        correct_train = 0
        total_train = 0
        
        for images, batch_labels in train_loader:
            images = images.to(device)
            batch_labels = batch_labels.to(device)
            
            optimizer.zero_grad()
            outputs = model(images)
            loss = criterion(outputs, batch_labels)
            loss.backward()
            optimizer.step()
            
            running_loss += loss.item() * images.size(0)
            _, preds = torch.max(outputs, 1)
            correct_train += torch.sum(preds == batch_labels.data).item()
            total_train += images.size(0)
            
        epoch_loss = running_loss / total_train
        epoch_train_acc = (correct_train / total_train) * 100
        
        # Validation Loop
        model.eval()
        val_loss = 0.0
        correct_val = 0
        total_val = 0
        
        with torch.no_grad():
            for images, batch_labels in val_loader:
                images = images.to(device)
                batch_labels = batch_labels.to(device)
                
                outputs = model(images)
                loss = criterion(outputs, batch_labels)
                
                val_loss += loss.item() * images.size(0)
                _, preds = torch.max(outputs, 1)
                correct_val += torch.sum(preds == batch_labels.data).item()
                total_val += images.size(0)
                
        epoch_val_loss = val_loss / total_val
        epoch_val_acc = (correct_val / total_val) * 100
        scheduler.step()
        
        print(f"Epoch [{epoch+1}/{epochs}] | Train Loss: {epoch_loss:.4f} Acc: {epoch_train_acc:.2f}% | Val Loss: {epoch_val_loss:.4f} Val Acc: {epoch_val_acc:.2f}%")
        
        # Save best model weights
        if epoch_val_acc > best_acc:
            best_acc = epoch_val_acc
            torch.save(model.state_dict(), model_out_path)
            print(f"--> Saved improved model checkpoint to {model_out_path} (Val Acc: {best_acc:.2f}%)")
            
    print(f"\nTraining Complete. Outstanding Peak Validation Accuracy: {best_acc:.2f}%")
    print(f"You can now copy the weights file from '{model_out_path}' and feed it directly into your SentinelFace calibration panel!")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="SentinelFace FF++ C23 Training Script")
    parser.add_argument("--data_dir", default="", help="Path to raw FaceForensics++ video directory")
    parser.add_argument("--processed_dir", default="./faceforensics_processed_dataset", help="Output dir for extracted face images")
    parser.add_argument("--out_weights", default="./faceforensics_c23_model.pth", help="Target output file path for the trained model weights")
    parser.add_argument("--epochs", type=int, default=10, help="Number of fine-tuning epochs")
    parser.add_argument("--batch_size", type=int, default=16, help="Mini-batch size")
    parser.add_argument("--lr", type=float, default=1e-4, help="Learning rate")
    args = parser.parse_args()
    
    # Check if processed directory already has images
    skip_preprocess = False
    real_dir = os.path.join(args.processed_dir, "real")
    fake_dir = os.path.join(args.processed_dir, "fake")
    
    if os.path.exists(real_dir) or os.path.exists(fake_dir):
        real_files = [f for f in os.listdir(real_dir) if f.endswith((".jpg", ".png", ".jpeg"))] if os.path.exists(real_dir) else []
        fake_files = [f for f in os.listdir(fake_dir) if f.endswith((".jpg", ".png", ".jpeg"))] if os.path.exists(fake_dir) else []
        if len(real_files) > 0 or len(fake_files) > 0:
            print(f"Detected {len(real_files) + len(fake_files)} existing preprocessed face images in '{args.processed_dir}' (Real: {len(real_files)}, Fake: {len(fake_files)}).")
            print("Skipping Phase 1 (preprocessing) and proceeding straight to Phase 2 neural network fine-tuning!")
            skip_preprocess = True

    if not skip_preprocess:
        if not args.data_dir:
            print("Error: --data_dir is required because no preprocessed dataset was detected under " + args.processed_dir)
            print("Please provide the raw video directory using --data_dir \"C:\\path\\to\\raw_videos\"")
            sys.exit(1)
            
        # 1. Video preprocessing and face cropping
        success = preprocess_dataset(args.data_dir, args.processed_dir)
        if not success:
            sys.exit(1)
            
    # 2. PyTorch Training
    train_model(args.processed_dir, args.out_weights, epochs=args.epochs, batch_size=args.batch_size, lr=args.lr)
