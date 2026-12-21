"""
ML06 V03 - Matériaux d'une tâche PyTorch Model

PyTorch model for ML06 (Matériaux d'une tâche).
Predicts 10 material consumptions per unit of work.
"""

import torch
import torch.nn as nn
import torch.nn.functional as F


class ML06MatieresModel(nn.Module):
    """ML06 - Consommations de matériaux par unité prediction using PyTorch.

    Predicts 10 material quantities per unit:
    - ciment_kg, sable_m3, gravier_m3, acier_kg, briques_u, bois_m3, carrelage_m2, peinture_L, couverture_m2, eau_L
    """

    def __init__(self, input_dim=18, hidden_dims=[128, 64, 32], dropout=0.3, output_dim=10):
        super(ML06MatieresModel, self).__init__()

        # Input projection
        self.input_proj = nn.Linear(input_dim, hidden_dims[0])

        # Hidden layers
        layers = []
        prev = hidden_dims[0]
        for hd in hidden_dims[1:]:
            layers.extend([
                nn.Linear(prev, hd),
                nn.BatchNorm1d(hd),
                nn.ReLU(),
                nn.Dropout(dropout)
            ])
            prev = hd

        self.hidden = nn.Sequential(*layers)

        # Output head for 10 material consumptions
        self.matieres_head = nn.Linear(prev, output_dim)

        self._initialize_weights()

    def _initialize_weights(self):
        for m in self.modules():
            if isinstance(m, nn.Linear):
                nn.init.xavier_uniform_(m.weight)
                if m.bias is not None:
                    nn.init.constant_(m.bias, 0)
            elif isinstance(m, nn.BatchNorm1d):
                nn.init.constant_(m.weight, 1)
                nn.init.constant_(m.bias, 0)

    def forward(self, x):
        x = F.relu(self.input_proj(x))
        x = self.hidden(x)
        matieres = self.matieres_head(x)
        return matieres


class ML06Predictor:
    """ML06 Predictor with training loop using PyTorch."""

    def __init__(self, model=None, lr=1e-3, device=None):
        self.device = device or torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        self.model = model or ML06MatieresModel().to(self.device)
        self.lr = lr
        self.history = {}

        # Target column names for ML06
        self.target_cols = [
            "ciment_kg", "sable_m3", "gravier_m3", "acier_kg",
            "briques_u", "bois_m3", "carrelage_m2", "peinture_L",
            "couverture_m2", "eau_L"
        ]

    def train(self, train_loader, val_loader, n_epochs=100, weight_decay=1e-5):
        optimizer = torch.optim.Adam(self.model.parameters(),
                                     lr=self.lr, weight_decay=weight_decay)
        scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(optimizer,
                                                               patience=10,
                                                               factor=0.5)
        criterion = nn.MSELoss()

        best_val_loss = float('inf')
        patience_counter = 0

        for epoch in range(n_epochs):
            # Training
            self.model.train()
            train_loss = 0
            train_count = 0

            for batch in train_loader:
                inputs = batch['X'].to(self.device)
                targets = batch['y'][:, :].to(self.device)  # All 10 targets

                optimizer.zero_grad()
                outputs = self.model(inputs)

                loss = criterion(outputs, targets)

                loss.backward()
                optimizer.step()

                train_loss += loss.item()
                train_count += 1

            # Validation
            self.model.eval()
            val_loss = 0
            val_count = 0
            with torch.no_grad():
                for batch in val_loader:
                    inputs = batch['X'].to(self.device)
                    targets = batch['y'][:, :].to(self.device)

                    outputs = self.model(inputs)
                    loss = criterion(outputs, targets)

                    val_loss += loss.item()
                    val_count += 1

            avg_train = train_loss / max(train_count, 1)
            avg_val = val_loss / max(val_count, 1)

            self.history.setdefault('epochs', []).append({
                'epoch': epoch,
                'train_loss': avg_train,
                'val_loss': avg_val,
            })

            scheduler.step(avg_val)

            if epoch % 10 == 0 or epoch == n_epochs - 1:
                print(f"  Epoch {epoch}: train_loss={avg_train:.4f}, val_loss={avg_val:.4f}")

            # Early stopping
            if avg_val < best_val_loss:
                best_val_loss = avg_val
                patience_counter = 0
                self.best_state = self.model.state_dict()
            else:
                patience_counter += 1
                if patience_counter > 15 and epoch > 20:
                    print(f"  Early stopping at epoch {epoch}")
                    break

        # Load best state
        if hasattr(self, 'best_state'):
            self.model.load_state_dict(self.best_state)

        return self

    def predict(self, X):
        """Make predictions on new data."""
        self.model.eval()
        with torch.no_grad():
            inputs = torch.from_numpy(X.astype(np.float32)).to(self.device)
            outputs = self.model(inputs)

        return {
            col: outputs[:, i].cpu().numpy()
            for i, col in enumerate(self.target_cols)
        }

    def save(self, path):
        """Save model and metadata."""
        torch.save({
            'model_state_dict': self.model.state_dict(),
            'model_class': 'ML06MatieresModel',
            'input_dim': self.model.input_proj.in_features,
            'output_dim': self.model.matieres_head.out_features,
            'history': self.history,
            'config': {
                'lr': self.lr,
                'architecture': 'ML06MatieresModel',
                'output_dim': 10,
                'target_cols': self.target_cols,
                'real_synthetic_ratio': '50/50',
                'framework': 'pytorch',
            }
        }, path)

    @classmethod
    def load(cls, path, device=None):
        """Load model from saved path."""
        ckpt = torch.load(path, weights_only=False)
        model = ML06MatieresModel(
            input_dim=ckpt['input_dim'],
            output_dim=ckpt['output_dim']
        ).to(device or 'cpu')
        model.load_state_dict(ckpt['model_state_dict'])
        predictor = cls(model=model)
        predictor.history = ckpt.get('history', {})
        predictor.target_cols = ckpt.get('target_cols', predictor.target_cols)
        return predictor


def prepare_ml06_data(dataset_path, batch_size=32):
    """Prepare ML06 data loaders from V03 dataset."""
    import numpy as np

    ckpt = torch.load(dataset_path, weights_only=False)

    train_real = ckpt['train_real']
    train_synthetic = ckpt['train_synthetic']
    test_real = ckpt['test_real']
    test_synthetic = ckpt['test_synthetic']

    # Combine real and synthetic 50/50
    all_train_X = []
    all_train_y = []
    all_train_synthetic = []

    for ds, is_synth in [(train_real, False), (train_synthetic, True)]:
        if len(ds) > 0:
            X = ds.X.numpy() if hasattr(ds, 'X') else np.zeros((len(ds), 18))
            y = ds.y.numpy() if hasattr(ds, 'y') else np.zeros((len(ds), 10))
            all_train_X.append(X)
            all_train_y.append(y)
            all_train_synthetic.append(np.zeros(len(X)) if not is_synth else np.ones(len(X)))

    if all_train_X:
        X_train = np.vstack(all_train_X)
        y_train = np.vstack(all_train_y)
        synth_train = np.concatenate(all_train_synthetic)
    else:
        X_train = np.zeros((100, 18))
        y_train = np.zeros((100, 10))
        synth_train = np.zeros(100)

    # Same for test
    all_test_X = []
    all_test_y = []
    all_test_synthetic = []

    for ds, is_synth in [(test_real, False), (test_synthetic, True)]:
        if len(ds) > 0:
            X = ds.X.numpy() if hasattr(ds, 'X') else np.zeros((len(ds), 18))
            y = ds.y.numpy() if hasattr(ds, 'y') else np.zeros((len(ds), 10))
            all_test_X.append(X)
            all_test_y.append(y)
            all_test_synthetic.append(np.zeros(len(X)) if not is_synth else np.ones(len(X)))

    if all_test_X:
        X_test = np.vstack(all_test_X)
        y_test = np.vstack(all_test_y)
        synth_test = np.concatenate(all_test_synthetic)
    else:
        X_test = np.zeros((50, 18))
        y_test = np.zeros((50, 10))
        synth_test = np.zeros(50)

    # Create PyTorch datasets
    train_dataset = torch.utils.data.TensorDataset(
        torch.from_numpy(X_train.astype(np.float32)),
        torch.from_numpy(y_train.astype(np.float32)),
        torch.from_numpy(synth_train.astype(np.float32))
    )

    test_dataset = torch.utils.data.TensorDataset(
        torch.from_numpy(X_test.astype(np.float32)),
        torch.from_numpy(y_test.astype(np.float32)),
        torch.from_numpy(synth_test.astype(np.float32))
    )

    train_loader = torch.utils.data.DataLoader(train_dataset, batch_size=batch_size, shuffle=True)
    test_loader = torch.utils.data.DataLoader(test_dataset, batch_size=batch_size, shuffle=False)

    return train_loader, test_loader


if __name__ == "__main__":
    print("ML06 Matieres PyTorch model module loaded")
    print(f"  Device: cuda available: {torch.cuda.is_available()}")