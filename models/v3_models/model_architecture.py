"""
ML03 V03 - PyTorch Model Architecture

Defines the neural network models for each module (ML01-ML06) using PyTorch.
"""

import torch
import torch.nn as nn
import torch.nn.functional as F


class MLPPredictor(nn.Module):
    """Multi-Layer Perceptron for regression tasks."""

    def __init__(self, input_dim, hidden_dims=[256, 128, 64], output_dim=1, dropout=0.3):
        super(MLPPredictor, self).__init__()

        layers = []
        prev_dim = input_dim

        for hidden_dim in hidden_dims:
            layers.append(nn.Linear(prev_dim, hidden_dim))
            layers.append(nn.BatchNorm1d(hidden_dim))
            layers.append(nn.ReLU())
            layers.append(nn.Dropout(dropout))
            prev_dim = hidden_dim

        layers.append(nn.Linear(prev_dim, output_dim))

        self.net = nn.Sequential(*layers)

    def forward(self, x):
        return self.net(x)


class ML01Model:
    """ML01 - Budget du projet model using PyTorch."""

    def __init__(self, input_dim=None, output_dim=3):
        if input_dim is None:
            input_dim = 24  # Based on champs_formulaires.json ML01 fields count
        self.model = MLPPredictor(input_dim=input_dim, output_dim=output_dim)
        self.input_dim = input_dim
        self.output_dim = output_dim

    def train(self, train_loader, val_loader, n_epochs=100, lr=0.001):
        device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        self.model.to(device)

        optimizer = torch.optim.Adam(self.model.parameters(), lr=lr)
        scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(optimizer, patience=10)
        criterion = nn.MSELoss()

        best_val_loss = float('inf')

        for epoch in range(n_epochs):
            self.model.train()
            train_loss = 0
            for batch in train_loader:
                inputs = batch['X'].to(device)
                targets = batch['y'].to(device)

                optimizer.zero_grad()
                outputs = self.model(inputs)
                loss = criterion(outputs, targets)
                loss.backward()
                optimizer.step()
                train_loss += loss.item()

            # Validation
            self.model.eval()
            val_loss = 0
            with torch.no_grad():
                for batch in val_loader:
                    inputs = batch['X'].to(device)
                    targets = batch['y'].to(device)
                    outputs = self.model(inputs)
                    loss = criterion(outputs, targets)
                    val_loss += loss.item()

            val_loss /= len(val_loader) if len(val_loader) > 0 else 1
            train_loss /= len(train_loader)

            scheduler.step(val_loss)

            if epoch % 10 == 0 or epoch == n_epochs - 1:
                print(f"  Epoch {epoch}: train_loss={train_loss:.4f}, val_loss={val_loss:.4f}")

            # Early stopping
            if val_loss < best_val_loss:
                best_val_loss = val_loss
            elif epoch > 20 and val_loss > best_val_loss * 1.05:
                print(f"  Early stopping at epoch {epoch}")
                break

        return self

    def predict(self, X):
        self.model.eval()
        with torch.no_grad():
            inputs = torch.from_numpy(X).float()
            preds = self.model(inputs)
        return preds.numpy()


class ML03Model:
    """ML03 - Matériaux du projet model using PyTorch (multi-output)."""

    def __init__(self, input_dim=None, output_dim=10):
        if input_dim is None:
            input_dim = 30  # Based on champs_formulaires.json ML03 fields count
        self.model = MLPPredictor(input_dim=input_dim, output_dim=output_dim)
        self.input_dim = input_dim
        self.output_dim = output_dim

    # Same training/predict methods as ML01Model


class ML05Model:
    """ML05 - Heures de main-d'œuvre model using PyTorch."""

    def __init__(self, input_dim=None, output_dim=1):
        if input_dim is None:
            input_dim = 15  # Based on champs_formulaires.json ML05 fields count
        self.model = MLPPredictor(input_dim=input_dim, output_dim=output_dim)
        self.input_dim = input_dim
        self.output_dim = output_dim


class ML06Model:
    """ML06 - Matériaux d'une tâche model using PyTorch (multi-output)."""

    def __init__(self, input_dim=None, output_dim=10):
        if input_dim is None:
            input_dim = 20  # Based on champs_formulaires.json ML06 fields count
        self.model = MLPPredictor(input_dim=input_dim, output_dim=output_dim)
        self.input_dim = input_dim
        self.output_dim = output_dim